import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import {
  AgentRole,
  BudgetExceededError,
  DEFAULT_LIMITS,
  ExecutionMode,
} from '@aakaar/shared';
import type { TokenUsage } from './openrouter.js';

export interface ModelPricingSpec {
  modelId: string;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  contextWindowTokens: number;
  maxOutputTokens: number;
  supportsToolCalling: boolean;
  supportsParallelToolCalls: boolean;
  supportsStructuredOutput: boolean;
}

/**
 * Verified OpenRouter pricing & capability metadata.
 * Pricing uses conservative upper bounds of observed OpenRouter provider rates.
 */
export const MODEL_PRICING_REGISTRY: Record<string, ModelPricingSpec> = {
  'deepseek/deepseek-v4.1-flash-1214': {
    modelId: 'deepseek/deepseek-v4.1-flash-1214',
    inputUsdPerMillion: 0.1,
    outputUsdPerMillion: 0.46,
    contextWindowTokens: 1_000_000,
    maxOutputTokens: 384_000,
    supportsToolCalling: true,
    supportsParallelToolCalls: true,
    supportsStructuredOutput: true,
  },
  'anthropic/claude-3.5-sonnet': {
    modelId: 'anthropic/claude-3.5-sonnet',
    inputUsdPerMillion: 3.0,
    outputUsdPerMillion: 15.0,
    contextWindowTokens: 200_000,
    maxOutputTokens: 8_192,
    supportsToolCalling: true,
    supportsParallelToolCalls: true,
    supportsStructuredOutput: true,
  },
  'openai/gpt-4o-mini': {
    modelId: 'openai/gpt-4o-mini',
    inputUsdPerMillion: 0.15,
    outputUsdPerMillion: 0.6,
    contextWindowTokens: 128_000,
    maxOutputTokens: 16_384,
    supportsToolCalling: true,
    supportsParallelToolCalls: true,
    supportsStructuredOutput: true,
  },
};

export interface CostEstimateResult {
  estimatedCostUsd?: number;
  status: 'estimated' | 'unknown_model_pricing' | 'missing_usage';
}

export function normalizeModelId(modelId: string): string {
  return modelId.startsWith('simulation(') && modelId.endsWith(')')
    ? modelId.slice('simulation('.length, -1)
    : modelId;
}

export function estimateModelCostUsd(
  modelId: string,
  usage?: TokenUsage
): CostEstimateResult {
  if (!usage) {
    return { status: 'missing_usage' };
  }
  const normalizedId = normalizeModelId(modelId);
  const spec = MODEL_PRICING_REGISTRY[normalizedId];
  if (!spec) {
    return { status: 'unknown_model_pricing' };
  }
  const inputCost = (usage.promptTokens / 1_000_000) * spec.inputUsdPerMillion;
  const outputCost = (usage.completionTokens / 1_000_000) * spec.outputUsdPerMillion;
  const estimatedCostUsd = Number((inputCost + outputCost).toFixed(8));
  return {
    estimatedCostUsd,
    status: 'estimated',
  };
}

export function estimateMaxRequestCostUsd(
  modelId: string,
  options: {
    estimatedInputTokens: number;
    maxOutputTokens: number;
    explicitRiskAllowanceUsd?: number;
  }
): {
  reservedCostUsd?: number;
  status: 'estimated' | 'explicit_risk_allowance' | 'unknown_model_pricing';
} {
  const normalizedId = normalizeModelId(modelId);
  const spec = MODEL_PRICING_REGISTRY[normalizedId];
  if (!spec) {
    if (
      typeof options.explicitRiskAllowanceUsd === 'number' &&
      Number.isFinite(options.explicitRiskAllowanceUsd) &&
      options.explicitRiskAllowanceUsd >= 0
    ) {
      return {
        reservedCostUsd: Number(options.explicitRiskAllowanceUsd.toFixed(8)),
        status: 'explicit_risk_allowance',
      };
    }
    return { status: 'unknown_model_pricing' };
  }

  const inputCost = (Math.max(0, options.estimatedInputTokens) / 1_000_000) * spec.inputUsdPerMillion;
  const outputCost = (Math.max(0, options.maxOutputTokens) / 1_000_000) * spec.outputUsdPerMillion;
  return {
    reservedCostUsd: Number((inputCost + outputCost).toFixed(8)),
    status: 'estimated',
  };
}

export function findMonorepoRoot(startDir = process.cwd()): string {
  let current = path.resolve(startDir);
  while (true) {
    if (fsSync.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(startDir);
    }
    current = parent;
  }
}

export function getDefaultDevelopmentSpendingPath(startDir = process.cwd()): string {
  return path.join(findMonorepoRoot(startDir), '.aakaar-data', 'development-spending.json');
}

interface PersistedReservationRecord {
  id: string;
  generationId?: string;
  reservedCostUsd: number;
  pid: number;
  createdAt: string;
}

interface PersistedDevelopmentSpendingState {
  version: 1;
  maxLiveSpendUsd: number;
  settledSpendUsd: number;
  recoveredReservedUsd: number;
  activeReservations: Record<string, PersistedReservationRecord>;
  reconciledIds: string[];
  lastResetAt?: string;
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return code === 'EPERM';
  }
}

export interface DevelopmentSpendingOptions {
  maxLiveSpendUsd?: number;
  /**
   * File path for persistent spending ledger. Pass `null` (or omit in unit tests) for in-memory mode.
   * Use `getDefaultDevelopmentSpendingPath()` in server entrypoints.
   */
  persistencePath?: string | null;
  /**
   * Age after which an active reservation is considered stale/abandoned even if its PID is still alive.
   * Defaults to 15 minutes.
   */
  staleReservationMs?: number;
  /**
   * Timeout waiting for cross-process file lock in ms. Defaults to 5000ms.
   */
  lockTimeoutMs?: number;
}

/**
 * Cross-process safe, mutex + file-lock serialized development-wide live spending tracker.
 * Simulation mode never consumes live USD budget.
 */
export class DevelopmentSpendingTracker {
  public readonly maxLiveSpendUsd: number;
  public readonly persistencePath: string | null;
  public readonly staleReservationMs: number;
  public readonly lockTimeoutMs: number;

  private settledSpendUsd = 0;
  private recoveredReservedUsd = 0;
  private activeReservations = new Map<string, PersistedReservationRecord>();
  private reconciledIds = new Set<string>();
  private lastResetAt?: string;
  private mutex: Promise<void> = Promise.resolve();

  constructor(options: DevelopmentSpendingOptions = {}) {
    this.maxLiveSpendUsd =
      options.maxLiveSpendUsd ?? DEFAULT_LIMITS.DEVELOPMENT_SPENDING_CEILING_USD;
    this.persistencePath = options.persistencePath ?? null;
    this.staleReservationMs = options.staleReservationMs ?? 15 * 60_000;
    this.lockTimeoutMs = options.lockTimeoutMs ?? 5_000;
  }

  private async acquireFileLock(): Promise<(() => Promise<void>) | null> {
    if (!this.persistencePath) return null;
    const lockPath = `${this.persistencePath}.lock`;
    await fs.mkdir(path.dirname(lockPath), { recursive: true });
    const deadline = Date.now() + this.lockTimeoutMs;

    while (true) {
      try {
        const handle = await fs.open(lockPath, 'wx');
        await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now() }), 'utf8');
        await handle.close();
        return async () => {
          try {
            await fs.unlink(lockPath);
          } catch (err) {
            if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
              throw err;
            }
          }
        };
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'EEXIST') {
          throw err;
        }
        // Check for stale lockfile from a dead process
        try {
          const lockRaw = await fs.readFile(lockPath, 'utf8');
          const lockInfo = JSON.parse(lockRaw) as { pid?: number; createdAt?: number };
          const ownerDead = typeof lockInfo.pid === 'number' && !isProcessAlive(lockInfo.pid);
          const lockExpired =
            typeof lockInfo.createdAt === 'number' && Date.now() - lockInfo.createdAt > 30_000;
          if (ownerDead || lockExpired) {
            await fs.unlink(lockPath).catch(() => {});
            continue;
          }
        } catch {
          // Lockfile may have just been released; retry
        }
        if (Date.now() >= deadline) {
          throw new Error(`Timed out acquiring development spending lock: ${lockPath}`);
        }
        await new Promise((r) => setTimeout(r, 10));
      }
    }
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.mutex;
    this.mutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    let releaseFileLock: (() => Promise<void>) | null = null;
    try {
      releaseFileLock = await this.acquireFileLock();
      await this.loadFromDisk();
      return await fn();
    } finally {
      if (releaseFileLock) {
        await releaseFileLock();
      }
      release();
    }
  }

  private async loadFromDisk(): Promise<void> {
    if (!this.persistencePath) return;

    try {
      const raw = await fs.readFile(this.persistencePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedDevelopmentSpendingState>;
      this.settledSpendUsd = typeof parsed.settledSpendUsd === 'number' ? parsed.settledSpendUsd : 0;
      this.recoveredReservedUsd =
        typeof parsed.recoveredReservedUsd === 'number' ? parsed.recoveredReservedUsd : 0;
      this.lastResetAt = parsed.lastResetAt;
      this.reconciledIds = new Set(Array.isArray(parsed.reconciledIds) ? parsed.reconciledIds : []);
      this.activeReservations = new Map();

      const active = parsed.activeReservations ?? {};
      let recoveredAny = false;
      const now = Date.now();
      for (const [id, rec] of Object.entries(active)) {
        const ownerDead = !isProcessAlive(rec.pid);
        const createdMs = Date.parse(rec.createdAt);
        const isStale = Number.isFinite(createdMs) && now - createdMs > this.staleReservationMs;

        if (ownerDead || isStale) {
          // Recover incomplete reservations only if owning process is dead or reservation is stale.
          this.settledSpendUsd += rec.reservedCostUsd;
          this.recoveredReservedUsd += rec.reservedCostUsd;
          this.reconciledIds.add(id);
          recoveredAny = true;
        } else {
          this.activeReservations.set(id, rec);
        }
      }
      if (recoveredAny) {
        await this.persistState();
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        throw err;
      }
    }
  }

  private async persistState(): Promise<void> {
    if (!this.persistencePath) return;
    const dir = path.dirname(this.persistencePath);
    await fs.mkdir(dir, { recursive: true });
    const state: PersistedDevelopmentSpendingState = {
      version: 1,
      maxLiveSpendUsd: this.maxLiveSpendUsd,
      settledSpendUsd: Number(this.settledSpendUsd.toFixed(8)),
      recoveredReservedUsd: Number(this.recoveredReservedUsd.toFixed(8)),
      activeReservations: Object.fromEntries(this.activeReservations.entries()),
      reconciledIds: Array.from(this.reconciledIds).slice(-500),
      ...(this.lastResetAt ? { lastResetAt: this.lastResetAt } : {}),
    };
    const tmpPath = `${this.persistencePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    await fs.rename(tmpPath, this.persistencePath);
  }

  private getReservedSpendUnsafe(): number {
    let total = 0;
    for (const rec of this.activeReservations.values()) {
      total += rec.reservedCostUsd;
    }
    return total;
  }

  getLiveSpendUsd(): number {
    return Number(this.settledSpendUsd.toFixed(8));
  }

  getReservedSpendUsd(): number {
    return Number(this.getReservedSpendUnsafe().toFixed(8));
  }

  getRemainingLiveSpendUsd(): number {
    const committed = this.settledSpendUsd + this.getReservedSpendUnsafe();
    return Math.max(0, Number((this.maxLiveSpendUsd - committed).toFixed(8)));
  }

  async getSnapshot(): Promise<{
    maxLiveSpendUsd: number;
    settledSpendUsd: number;
    reservedSpendUsd: number;
    recoveredReservedUsd: number;
    remainingLiveSpendUsd: number;
    activeReservationCount: number;
    lastResetAt?: string;
  }> {
    return this.withLock(async () => ({
      maxLiveSpendUsd: this.maxLiveSpendUsd,
      settledSpendUsd: this.getLiveSpendUsd(),
      reservedSpendUsd: this.getReservedSpendUsd(),
      recoveredReservedUsd: Number(this.recoveredReservedUsd.toFixed(8)),
      remainingLiveSpendUsd: this.getRemainingLiveSpendUsd(),
      activeReservationCount: this.activeReservations.size,
      ...(this.lastResetAt ? { lastResetAt: this.lastResetAt } : {}),
    }));
  }

  async reserve(params: {
    reservationId: string;
    generationId?: string;
    reservedCostUsd: number;
    executionMode: ExecutionMode;
  }): Promise<void> {
    if (params.executionMode === 'simulation') {
      return;
    }
    await this.withLock(async () => {
      const reserved = this.getReservedSpendUnsafe();
      const projected = this.settledSpendUsd + reserved + params.reservedCostUsd;
      if (projected > this.maxLiveSpendUsd + 1e-12) {
        throw new BudgetExceededError(
          `Development-wide live spending ceiling ($${this.maxLiveSpendUsd.toFixed(2)}) would be exceeded (settled=$${this.settledSpendUsd.toFixed(4)}, reserved=$${reserved.toFixed(4)}, requested=$${params.reservedCostUsd.toFixed(4)}).`,
          {
            scope: 'development',
            settledSpendUsd: this.settledSpendUsd,
            reservedSpendUsd: reserved,
            requestedUsd: params.reservedCostUsd,
            maxLiveSpendUsd: this.maxLiveSpendUsd,
          }
        );
      }
      this.activeReservations.set(params.reservationId, {
        id: params.reservationId,
        generationId: params.generationId,
        reservedCostUsd: params.reservedCostUsd,
        pid: process.pid,
        createdAt: new Date().toISOString(),
      });
      await this.persistState();
    });
  }

  async reconcile(params: {
    reservationId: string;
    settledCostUsd: number;
  }): Promise<void> {
    await this.withLock(async () => {
      if (this.reconciledIds.has(params.reservationId)) {
        return;
      }
      this.activeReservations.delete(params.reservationId);
      this.settledSpendUsd += Math.max(0, params.settledCostUsd);
      this.reconciledIds.add(params.reservationId);
      await this.persistState();
    });
  }

  async release(reservationId: string): Promise<void> {
    await this.withLock(async () => {
      if (this.activeReservations.delete(reservationId)) {
        await this.persistState();
      }
    });
  }

  async reset(): Promise<void> {
    await this.withLock(async () => {
      this.settledSpendUsd = 0;
      this.recoveredReservedUsd = 0;
      this.activeReservations.clear();
      this.reconciledIds.clear();
      this.lastResetAt = new Date().toISOString();
      await this.persistState();
    });
  }
}

export interface GenerationBudgetConfig {
  generationId?: string;
  maxGenerationRequests?: number;
  perAgentRequestLimits?: Partial<Record<AgentRole, number>>;
  perGenerationMaxUsd?: number;
  developmentBudget?: DevelopmentSpendingTracker;
  explicitRiskAllowanceUsd?: number;
  enforceInSimulation?: boolean;
}

export interface DispatchReservation {
  id: string;
  role: AgentRole;
  executionMode: ExecutionMode;
  modelId: string;
  reservedRequests: number;
  reservedCostUsd: number;
  settled: boolean;
}

export interface GenerationBudgetSnapshot {
  generationId?: string;
  maxGenerationRequests: number;
  totalRequestsUsed: number;
  reservedRequests: number;
  remainingGenerationRequests: number;
  requestsByRole: Record<AgentRole, number>;
  perAgentRequestLimits: Record<AgentRole, number>;
  perGenerationMaxUsd: number;
  totalEstimatedCostUsd: number;
  totalActualCostUsd?: number;
  reservedCostUsd: number;
  committedCostUsd: number;
  remainingGenerationUsd: number;
  unknownCostRequests: number;
  totalSdkSteps: number;
  totalToolExecutions: number;
  totalRetries: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalReasoningTokens: number;
}

export class GenerationBudgetTracker {
  public readonly generationId?: string;
  public readonly maxGenerationRequests: number;
  public readonly perAgentRequestLimits: Record<AgentRole, number>;
  public readonly perGenerationMaxUsd: number;
  public readonly developmentBudget?: DevelopmentSpendingTracker;
  public readonly explicitRiskAllowanceUsd?: number;
  public readonly enforceInSimulation: boolean;

  private committedRequests = 0;
  private reservedRequests = 0;
  private readonly committedByRole: Record<AgentRole, number> = {
    orchestrator: 0,
    designer: 0,
    builder: 0,
    qa: 0,
  };
  private readonly reservedByRole: Record<AgentRole, number> = {
    orchestrator: 0,
    designer: 0,
    builder: 0,
    qa: 0,
  };
  private totalEstimatedCostUsd = 0;
  private totalActualCostUsd = 0;
  private hasActualCost = false;
  private committedCostUsd = 0;
  private reservedCostUsd = 0;
  private unknownCostRequests = 0;
  private totalSdkSteps = 0;
  private totalToolExecutions = 0;
  private totalRetries = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private totalReasoningTokens = 0;
  private mutex: Promise<void> = Promise.resolve();

  constructor(config: GenerationBudgetConfig = {}) {
    this.generationId = config.generationId;
    this.maxGenerationRequests =
      config.maxGenerationRequests ?? DEFAULT_LIMITS.MAX_MODEL_REQUESTS_PER_GENERATION;
    this.perAgentRequestLimits = {
      orchestrator:
        config.perAgentRequestLimits?.orchestrator ??
        DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.orchestrator,
      designer:
        config.perAgentRequestLimits?.designer ??
        DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.designer,
      builder:
        config.perAgentRequestLimits?.builder ??
        DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.builder,
      qa:
        config.perAgentRequestLimits?.qa ??
        DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.qa,
    };
    this.perGenerationMaxUsd =
      config.perGenerationMaxUsd ?? DEFAULT_LIMITS.PER_GENERATION_SPENDING_CEILING_USD;
    this.developmentBudget = config.developmentBudget;
    this.explicitRiskAllowanceUsd = config.explicitRiskAllowanceUsd;
    this.enforceInSimulation = config.enforceInSimulation ?? true;
  }

  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.mutex;
    this.mutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  getRemainingRequests(role: AgentRole): number {
    const genUsed = this.committedRequests + this.reservedRequests;
    const genRemaining = Math.max(0, this.maxGenerationRequests - genUsed);
    const roleUsed = this.committedByRole[role] + this.reservedByRole[role];
    const roleRemaining = Math.max(0, this.perAgentRequestLimits[role] - roleUsed);
    return Math.min(genRemaining, roleRemaining);
  }

  getRemainingUsdBudget(): number {
    const committed = this.committedCostUsd + this.reservedCostUsd;
    return Math.max(0, Number((this.perGenerationMaxUsd - committed).toFixed(8)));
  }

  async reserveDispatch(params: {
    role: AgentRole;
    executionMode: ExecutionMode;
    modelId: string;
    estimatedInputTokens: number;
    maxOutputTokens: number;
  }): Promise<DispatchReservation> {
    return this.withLock(async () => {
      const enforceRequests = params.executionMode === 'live' || this.enforceInSimulation;
      if (enforceRequests) {
        const genUsed = this.committedRequests + this.reservedRequests;
        if (genUsed >= this.maxGenerationRequests) {
          throw new BudgetExceededError(
            `Generation model request budget exhausted (${genUsed}/${this.maxGenerationRequests}).`,
            {
              scope: 'generation_requests',
              generationId: this.generationId,
              role: params.role,
              totalRequestsUsed: genUsed,
              maxGenerationRequests: this.maxGenerationRequests,
            }
          );
        }

        const roleUsed = this.committedByRole[params.role] + this.reservedByRole[params.role];
        const roleLimit = this.perAgentRequestLimits[params.role];
        if (roleUsed >= roleLimit) {
          throw new BudgetExceededError(
            `Agent "${params.role}" model request budget exhausted (${roleUsed}/${roleLimit}).`,
            {
              scope: 'agent_requests',
              generationId: this.generationId,
              role: params.role,
              roleRequestsUsed: roleUsed,
              roleLimit,
            }
          );
        }
      }

      let reservedCostUsd = 0;
      if (params.executionMode === 'live') {
        const maxCost = estimateMaxRequestCostUsd(params.modelId, {
          estimatedInputTokens: params.estimatedInputTokens,
          maxOutputTokens: params.maxOutputTokens,
          explicitRiskAllowanceUsd: this.explicitRiskAllowanceUsd,
        });
        if (maxCost.reservedCostUsd === undefined) {
          throw new BudgetExceededError(
            `Cannot establish a reliable maximum request cost for unknown model "${params.modelId}". Configure pricing or explicitRiskAllowanceUsd.`,
            {
              scope: 'unknown_model_pricing',
              generationId: this.generationId,
              role: params.role,
              modelId: params.modelId,
            }
          );
        }
        reservedCostUsd = maxCost.reservedCostUsd;
        const projectedGenUsd = this.committedCostUsd + this.reservedCostUsd + reservedCostUsd;
        if (projectedGenUsd > this.perGenerationMaxUsd + 1e-12) {
          throw new BudgetExceededError(
            `Per-generation spending ceiling ($${this.perGenerationMaxUsd.toFixed(2)}) would be exceeded (committed=$${this.committedCostUsd.toFixed(4)}, reserved=$${this.reservedCostUsd.toFixed(4)}, requested=$${reservedCostUsd.toFixed(4)}).`,
            {
              scope: 'generation_usd',
              generationId: this.generationId,
              role: params.role,
              committedCostUsd: this.committedCostUsd,
              reservedCostUsd: this.reservedCostUsd,
              requestedUsd: reservedCostUsd,
              perGenerationMaxUsd: this.perGenerationMaxUsd,
            }
          );
        }
      }

      const reservationId = `res_${randomUUID().slice(0, 12)}`;
      if (params.executionMode === 'live' && this.developmentBudget) {
        await this.developmentBudget.reserve({
          reservationId,
          generationId: this.generationId,
          reservedCostUsd,
          executionMode: params.executionMode,
        });
      }

      if (enforceRequests) {
        this.reservedRequests += 1;
        this.reservedByRole[params.role] += 1;
      }
      this.reservedCostUsd += reservedCostUsd;

      return {
        id: reservationId,
        role: params.role,
        executionMode: params.executionMode,
        modelId: params.modelId,
        reservedRequests: enforceRequests ? 1 : 0,
        reservedCostUsd,
        settled: false,
      };
    });
  }

  async reconcileReservation(
    reservation: DispatchReservation,
    outcome: {
      actualRequestsUsed: number;
      sdkSteps: number;
      toolExecutions: number;
      retriesIncrement?: number;
      usage?: TokenUsage;
      estimatedCostUsd?: number;
      actualCostUsd?: number;
      failed?: boolean;
    }
  ): Promise<void> {
    await this.withLock(async () => {
      if (reservation.settled) return;
      reservation.settled = true;

      const enforceRequests = reservation.executionMode === 'live' || this.enforceInSimulation;
      if (enforceRequests) {
        this.reservedRequests = Math.max(0, this.reservedRequests - reservation.reservedRequests);
        this.reservedByRole[reservation.role] = Math.max(
          0,
          this.reservedByRole[reservation.role] - reservation.reservedRequests
        );
        const requestsToCommit = Math.max(reservation.reservedRequests, outcome.actualRequestsUsed);
        this.committedRequests += requestsToCommit;
        this.committedByRole[reservation.role] += requestsToCommit;
      }

      this.totalSdkSteps += outcome.sdkSteps;
      this.totalToolExecutions += outcome.toolExecutions;
      if (outcome.retriesIncrement) {
        this.totalRetries += outcome.retriesIncrement;
      }

      if (outcome.usage) {
        this.totalInputTokens += outcome.usage.promptTokens;
        this.totalOutputTokens += outcome.usage.completionTokens;
        if (outcome.usage.reasoningTokens !== undefined) {
          this.totalReasoningTokens += outcome.usage.reasoningTokens;
        }
      }

      if (reservation.executionMode === 'live') {
        this.reservedCostUsd = Math.max(0, this.reservedCostUsd - reservation.reservedCostUsd);
        if (outcome.estimatedCostUsd !== undefined) {
          this.totalEstimatedCostUsd += outcome.estimatedCostUsd;
        }
        if (outcome.actualCostUsd !== undefined) {
          this.totalActualCostUsd += outcome.actualCostUsd;
          this.hasActualCost = true;
        }

        // Reconcile with actual cost, then usage estimate, then bounded reservation fallback.
        const settledCost =
          outcome.actualCostUsd ?? outcome.estimatedCostUsd ?? reservation.reservedCostUsd;
        if (outcome.actualCostUsd === undefined && outcome.estimatedCostUsd === undefined) {
          this.unknownCostRequests += 1;
        }
        this.committedCostUsd += settledCost;
        if (this.developmentBudget) {
          await this.developmentBudget.reconcile({
            reservationId: reservation.id,
            settledCostUsd: settledCost,
          });
        }
      }
    });
  }

  /**
   * Release a reservation ONLY when the request is proven not to have been dispatched.
   */
  async releaseReservation(reservation: DispatchReservation): Promise<void> {
    await this.withLock(async () => {
      if (reservation.settled) return;
      reservation.settled = true;

      const enforceRequests = reservation.executionMode === 'live' || this.enforceInSimulation;
      if (enforceRequests) {
        this.reservedRequests = Math.max(0, this.reservedRequests - reservation.reservedRequests);
        this.reservedByRole[reservation.role] = Math.max(
          0,
          this.reservedByRole[reservation.role] - reservation.reservedRequests
        );
      }

      if (reservation.executionMode === 'live') {
        this.reservedCostUsd = Math.max(0, this.reservedCostUsd - reservation.reservedCostUsd);
        if (this.developmentBudget) {
          await this.developmentBudget.release(reservation.id);
        }
      }
    });
  }

  getSnapshot(): GenerationBudgetSnapshot {
    return {
      generationId: this.generationId,
      maxGenerationRequests: this.maxGenerationRequests,
      totalRequestsUsed: this.committedRequests,
      reservedRequests: this.reservedRequests,
      remainingGenerationRequests: Math.max(
        0,
        this.maxGenerationRequests - (this.committedRequests + this.reservedRequests)
      ),
      requestsByRole: { ...this.committedByRole },
      perAgentRequestLimits: { ...this.perAgentRequestLimits },
      perGenerationMaxUsd: this.perGenerationMaxUsd,
      totalEstimatedCostUsd: Number(this.totalEstimatedCostUsd.toFixed(8)),
      ...(this.hasActualCost
        ? { totalActualCostUsd: Number(this.totalActualCostUsd.toFixed(8)) }
        : {}),
      reservedCostUsd: Number(this.reservedCostUsd.toFixed(8)),
      committedCostUsd: Number(this.committedCostUsd.toFixed(8)),
      remainingGenerationUsd: this.getRemainingUsdBudget(),
      unknownCostRequests: this.unknownCostRequests,
      totalSdkSteps: this.totalSdkSteps,
      totalToolExecutions: this.totalToolExecutions,
      totalRetries: this.totalRetries,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalReasoningTokens: this.totalReasoningTokens,
    };
  }
}
