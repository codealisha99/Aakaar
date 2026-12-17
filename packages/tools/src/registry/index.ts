import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { tool as aiTool, type CoreTool } from 'ai';
import {
  AgentRole,
  BusinessSpecification,
  CommandNotAllowedError,
  ConsoleLogger,
  DEFAULT_LIMITS,
  DependencyNotAllowedError,
  DesignSpecification,
  ExecutionStatus,
  Generation,
  GenerationStatus,
  Logger,
  NotFoundError,
  ObjectStorageAdapter,
  PathTraversalError,
  PermissionDeniedError,
  Project,
  QAReport,
  redactSecrets,
  sanitizeValue,
  Task,
  TaskResult,
  ToolInvocationRecord,
  ValidationError,
  ValidationStatus,
} from '@aakaar/shared';
import { SandboxManager } from '@aakaar/sandbox';

export interface BrowserController {
  open(url?: string): Promise<{ status: string; url?: string }>;
  navigate(url: string): Promise<{ url: string; title: string; statusCode: number | null }>;
  screenshot(name?: string): Promise<{ path: string; width: number; height: number }>;
  getConsoleLogs(): Promise<Array<{ type: string; text: string }>>;
  inspectPage(): Promise<{
    url: string;
    title: string;
    headings: string[];
    linkCount: number;
    formCount: number;
    buttonCount: number;
    imageCount: number;
    brokenImages: number;
    bodyTextLength: number;
  }>;
  checkResponsiveViewport(
    width: number,
    height: number
  ): Promise<{
    width: number;
    height: number;
    hasHorizontalOverflow: boolean;
    scrollWidth: number;
    clientWidth: number;
  }>;
  runSmokeTest(url: string): Promise<{
    passed: boolean;
    checks: Array<{ name: string; passed: boolean; detail?: string }>;
  }>;
  runFullBrowserQA?(
    url: string,
    options?: { routes?: string[]; screenshotDir?: string }
  ): Promise<QAReport>;
  close(): Promise<void>;
}

export interface ProjectStateStore {
  getProject(projectId: string): Promise<Project | null>;
  getGeneration(generationId: string): Promise<Generation | null>;
  updateGenerationStatus(
    generationId: string,
    status: GenerationStatus,
    extra?: {
      errorMessage?: string;
      previewUrl?: string;
      executionStatus?: ExecutionStatus;
      validationStatus?: ValidationStatus;
    }
  ): Promise<Generation>;
  createTask(task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>): Promise<Task>;
  getTask(taskId: string): Promise<Task | null>;
  listTasks(generationId: string): Promise<Task[]>;
  getTaskResult(taskId: string): Promise<TaskResult | null>;
  saveDesignSpecification(generationId: string, spec: DesignSpecification): Promise<DesignSpecification>;
  getDesignSpecification(generationId: string): Promise<DesignSpecification | null>;
  saveQAReport(generationId: string, report: QAReport): Promise<QAReport>;
  getQAReport(generationId: string): Promise<QAReport | null>;
  getBusinessSpecification(projectId: string): Promise<BusinessSpecification | null>;
  recordDelegation(request: {
    generationId: string;
    targetAgent: 'designer' | 'builder' | 'qa';
    task: string;
    reason: string;
    expectedOutput?: string;
    isRepair?: boolean;
  }): Promise<{ taskId: string; queued: boolean }>;
}

export interface ToolExecutionContext {
  agentRole: AgentRole;
  agentRunId?: string;
  generationId: string;
  projectId: string;
  store?: ProjectStateStore;
  sandboxManager?: SandboxManager;
  browserController?: BrowserController;
  storage?: ObjectStorageAdapter;
  logger?: Logger;
  maxToolExecutions?: number;
  maxIdenticalToolCalls?: number;
  maxToolOutputChars?: number;
  onToolInvocation?: (record: ToolInvocationRecord) => Promise<void> | void;
}

export interface ToolAuditEntry {
  timestamp: string;
  agentRole: AgentRole;
  generationId: string;
  toolName: string;
  inputMetadata: Record<string, unknown>;
  status: 'success' | 'error' | 'denied';
  durationMs: number;
  error?: string;
}

export interface RegisteredTool<TInput extends z.ZodTypeAny = z.ZodTypeAny, TOutput = unknown> {
  name: string;
  description: string;
  inputSchema: TInput;
  allowedAgents: readonly AgentRole[];
  execute: (input: z.infer<TInput>, ctx: ToolExecutionContext) => Promise<TOutput>;
}

function summarizeInputMetadata(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object') {
    return { valueType: typeof input };
  }
  const obj = input as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (key === 'content' || key === 'replaceText' || key === 'searchText') {
      summary[key] = typeof val === 'string' ? `[string:${val.length} chars]` : `[${typeof val}]`;
    } else if (typeof val === 'string' && val.length > 160) {
      summary[key] = `${val.slice(0, 160)}...(${val.length} chars)`;
    } else {
      summary[key] = val;
    }
  }
  return redactSecrets(summary);
}

const WRITE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'delete_file',
  'create_directory',
]);

const BUILD_OR_TEST_BARRIER_TOOLS = new Set([
  'run_build',
  'run_approved_command',
  'install_approved_dependencies',
  'publish_preview',
  'run_playwright_test',
]);

function normalizeToolPath(rawPath: string): string {
  const posix = rawPath.replace(/\\/g, '/').trim();
  const stripped = posix.replace(/^(?:\.\/)+/, '').replace(/\/+/g, '/');
  return stripped || '.';
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function boundToolOutput(
  result: unknown,
  maxChars: number = DEFAULT_LIMITS.MAX_TOOL_OUTPUT_CHARS
): unknown {
  if (result === undefined || result === null) return result;
  let serialized: string;
  try {
    serialized = typeof result === 'string' ? result : JSON.stringify(result);
  } catch {
    return result;
  }
  if (serialized.length <= maxChars) {
    return result;
  }
  if (typeof result === 'string') {
    return `${result.slice(0, maxChars)}\n... [truncated ${result.length - maxChars} chars]`;
  }
  if (typeof result === 'object' && !Array.isArray(result)) {
    const obj = result as Record<string, unknown>;
    const out: Record<string, unknown> = { truncated: true, originalSizeChars: serialized.length };
    const perFieldBudget = Math.max(512, Math.floor(maxChars / Math.max(1, Object.keys(obj).length)));
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && v.length > perFieldBudget) {
        out[k] = `${v.slice(0, perFieldBudget)}... [truncated ${v.length - perFieldBudget} chars]`;
      } else {
        out[k] = v;
      }
    }
    return out;
  }
  return {
    truncated: true,
    originalSizeChars: serialized.length,
    preview: serialized.slice(0, maxChars),
  };
}

class GenerationToolCoordinator {
  private readonly pathLocks = new Map<string, Promise<void>>();
  private barrierActive = false;
  private barrierPromise: Promise<void> = Promise.resolve();
  private activeWrites = 0;
  private writeWaiters: Array<() => void> = [];

  private notifyWriteFinished(): void {
    if (this.activeWrites === 0) {
      const waiters = this.writeWaiters.splice(0);
      for (const resolve of waiters) resolve();
    }
  }

  private async waitForActiveWrites(): Promise<void> {
    while (this.activeWrites > 0) {
      await new Promise<void>((resolve) => {
        this.writeWaiters.push(resolve);
      });
    }
  }

  async runWithCoordination<T>(
    toolName: string,
    rawInput: unknown,
    fn: () => Promise<T>
  ): Promise<T> {
    if (BUILD_OR_TEST_BARRIER_TOOLS.has(toolName)) {
      while (this.barrierActive) {
        await this.barrierPromise;
      }
      this.barrierActive = true;
      let releaseBarrier!: () => void;
      this.barrierPromise = new Promise<void>((resolve) => {
        releaseBarrier = resolve;
      });
      try {
        await this.waitForActiveWrites();
        return await fn();
      } finally {
        this.barrierActive = false;
        releaseBarrier();
      }
    }

    if (WRITE_TOOLS.has(toolName)) {
      while (this.barrierActive) {
        await this.barrierPromise;
      }
      const targetPath =
        rawInput && typeof rawInput === 'object' && typeof (rawInput as Record<string, unknown>).path === 'string'
          ? normalizeToolPath(String((rawInput as Record<string, unknown>).path))
          : '__global_write__';
      const prevLock = this.pathLocks.get(targetPath) ?? Promise.resolve();
      let releasePathLock!: () => void;
      const currentLock = new Promise<void>((resolve) => {
        releasePathLock = resolve;
      });
      this.pathLocks.set(targetPath, currentLock);
      this.activeWrites += 1;
      try {
        await prevLock;
        return await fn();
      } finally {
        this.activeWrites -= 1;
        this.notifyWriteFinished();
        releasePathLock();
        if (this.pathLocks.get(targetPath) === currentLock) {
          this.pathLocks.delete(targetPath);
        }
      }
    }

    // Read-only tools: if reading a path currently being written, wait for that path's write lock;
    // otherwise independent reads execute in parallel.
    const readPath =
      rawInput && typeof rawInput === 'object' && typeof (rawInput as Record<string, unknown>).path === 'string'
        ? normalizeToolPath(String((rawInput as Record<string, unknown>).path))
        : undefined;
    if (readPath && this.pathLocks.has(readPath)) {
      await this.pathLocks.get(readPath);
    }
    return fn();
  }
}

export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();
  private readonly auditLog: ToolAuditEntry[] = [];
  private readonly invocations: ToolInvocationRecord[] = [];
  private readonly coordinators = new Map<string, GenerationToolCoordinator>();
  private readonly logger: Logger;

  constructor(logger?: Logger) {
    this.logger = logger ?? new ConsoleLogger('ToolRegistry');
  }

  register<TInput extends z.ZodTypeAny, TOutput>(tool: RegisteredTool<TInput, TOutput>): this {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered.`);
    }
    this.tools.set(tool.name, tool as unknown as RegisteredTool);
    return this;
  }

  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  listAll(): RegisteredTool[] {
    return Array.from(this.tools.values());
  }

  listForAgent(agentRole: AgentRole): RegisteredTool[] {
    return this.listAll().filter((t) => t.allowedAgents.includes(agentRole));
  }

  getAuditLog(): readonly ToolAuditEntry[] {
    return this.auditLog;
  }

  getInvocations(generationId?: string): readonly ToolInvocationRecord[] {
    if (!generationId) return this.invocations;
    return this.invocations.filter((i) => i.generationId === generationId);
  }

  private getCoordinator(generationId: string): GenerationToolCoordinator {
    let coordinator = this.coordinators.get(generationId);
    if (!coordinator) {
      coordinator = new GenerationToolCoordinator();
      this.coordinators.set(generationId, coordinator);
    }
    return coordinator;
  }

  async execute(name: string, rawInput: unknown, ctx: ToolExecutionContext): Promise<unknown> {
    const start = Date.now();
    const startedAt = new Date(start).toISOString();
    const registered = this.tools.get(name);

    const recordInvocation = async (
      status: 'success' | 'error' | 'denied',
      sanitizedArgs: Record<string, unknown>,
      result?: unknown,
      error?: string
    ) => {
      const end = Date.now();
      const record: ToolInvocationRecord = {
        id: `tool_${randomUUID().slice(0, 8)}`,
        generationId: ctx.generationId,
        agentRunId: ctx.agentRunId,
        agentRole: ctx.agentRole,
        toolName: name,
        inputArguments: sanitizedArgs,
        status,
        startedAt,
        completedAt: new Date(end).toISOString(),
        durationMs: end - start,
        ...(result !== undefined ? { result: sanitizeValue(result) } : {}),
        ...(error !== undefined ? { error } : {}),
      };
      this.invocations.push(record);
      if (ctx.onToolInvocation) {
        await ctx.onToolInvocation(record);
      }
    };

    if (!registered) {
      const durationMs = Date.now() - start;
      const inputMeta = summarizeInputMetadata(rawInput);
      const errMsg = `Unknown tool: ${name}`;
      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'error',
        durationMs,
        error: errMsg,
      });
      await recordInvocation('error', inputMeta, undefined, errMsg);
      throw new Error(errMsg);
    }

    if (!registered.allowedAgents.includes(ctx.agentRole)) {
      const durationMs = Date.now() - start;
      const inputMeta = summarizeInputMetadata(rawInput);
      const msg = `Agent "${ctx.agentRole}" is not permitted to call tool "${name}".`;
      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'denied',
        durationMs,
        error: msg,
      });
      await recordInvocation('denied', inputMeta, undefined, msg);
      throw new PermissionDeniedError(msg, {
        agentRole: ctx.agentRole,
        toolName: name,
        allowedAgents: registered.allowedAgents,
      });
    }

    try {
      const parsed = registered.inputSchema.parse(rawInput);
      const coordinator = this.getCoordinator(ctx.generationId);
      const result = await coordinator.runWithCoordination(name, parsed, () =>
        registered.execute(parsed, ctx)
      );
      const durationMs = Date.now() - start;
      const inputMeta = summarizeInputMetadata(parsed);

      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'success',
        durationMs,
      });
      await recordInvocation('success', inputMeta, result);
      return result;
    } catch (error) {
      const durationMs = Date.now() - start;
      const errMsg = error instanceof Error ? error.message : String(error);
      const inputMeta = summarizeInputMetadata(rawInput);
      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'error',
        durationMs,
        error: errMsg,
      });
      await recordInvocation('error', inputMeta, undefined, errMsg);
      throw error;
    }
  }

  toAISDKTools(ctx: ToolExecutionContext): Record<string, CoreTool> {
    const permitted = this.listForAgent(ctx.agentRole);
    const sdkTools: Record<string, CoreTool> = {};
    const maxExecutions = ctx.maxToolExecutions ?? DEFAULT_LIMITS.MAX_TOOL_EXECUTIONS_PER_RUN;
    const maxIdentical = ctx.maxIdenticalToolCalls ?? DEFAULT_LIMITS.MAX_IDENTICAL_TOOL_CALLS;
    const maxOutputChars = ctx.maxToolOutputChars ?? DEFAULT_LIMITS.MAX_TOOL_OUTPUT_CHARS;
    let executionCount = 0;
    const identicalCounts = new Map<string, number>();

    for (const entry of permitted) {
      sdkTools[entry.name] = aiTool({
        description: entry.description,
        parameters: entry.inputSchema,
        execute: async (input) => {
          if (executionCount >= maxExecutions) {
            return {
              ok: false,
              recoverable: true,
              toolName: entry.name,
              errorCode: 'TOOL_EXECUTION_LIMIT_EXCEEDED',
              message: `Tool execution limit (${maxExecutions}) reached for this agent run. Summarize findings and return structured output.`,
            } satisfies RecoverableToolErrorResult;
          }

          const callKey = `${entry.name}:${stableStringify(input)}`;
          const priorCount = identicalCounts.get(callKey) ?? 0;
          if (priorCount >= maxIdentical) {
            return {
              ok: false,
              recoverable: true,
              toolName: entry.name,
              errorCode: 'REPEATED_TOOL_CALL',
              message: `Repeated identical tool call "${entry.name}" blocked after ${priorCount} identical calls. Use existing results or choose a different action.`,
            } satisfies RecoverableToolErrorResult;
          }

          executionCount += 1;
          identicalCounts.set(callKey, priorCount + 1);
          if (WRITE_TOOLS.has(entry.name)) {
            for (const key of identicalCounts.keys()) {
              const toolPrefix = key.split(':', 1)[0] ?? '';
              if (!WRITE_TOOLS.has(toolPrefix)) {
                identicalCounts.delete(key);
              }
            }
          }

          try {
            const rawResult = await this.execute(entry.name, input, ctx);
            return boundToolOutput(rawResult, maxOutputChars);
          } catch (error) {
            if (error instanceof PermissionDeniedError) {
              throw error;
            }
            const recoverable = toRecoverableToolError(entry.name, error);
            if (recoverable) {
              return recoverable;
            }
            throw error;
          }
        },
      });
    }
    return sdkTools;
  }

  private recordAudit(entry: ToolAuditEntry): void {
    this.auditLog.push(entry);
    this.logger.info('Tool execution', {
      agentRole: entry.agentRole,
      generationId: entry.generationId,
      toolName: entry.toolName,
      status: entry.status,
      durationMs: entry.durationMs,
      ...(entry.error ? { error: entry.error } : {}),
    });
  }
}

export interface RecoverableToolErrorResult {
  ok: false;
  recoverable: true;
  toolName: string;
  errorCode: string;
  message: string;
}

function toRecoverableToolError(
  toolName: string,
  error: unknown
): RecoverableToolErrorResult | null {
  if (error instanceof z.ZodError) {
    const summary = error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    return {
      ok: false,
      recoverable: true,
      toolName,
      errorCode: 'INVALID_TOOL_ARGUMENTS',
      message: String(sanitizeValue(`Invalid tool arguments: ${summary}`)),
    };
  }
  if (error instanceof PathTraversalError) {
    return {
      ok: false,
      recoverable: true,
      toolName,
      errorCode: error.code,
      message: 'Access denied: path must remain within the workspace.',
    };
  }
  if (
    error instanceof ValidationError ||
    error instanceof NotFoundError ||
    error instanceof CommandNotAllowedError ||
    error instanceof DependencyNotAllowedError
  ) {
    return {
      ok: false,
      recoverable: true,
      toolName,
      errorCode: error.code,
      message: String(sanitizeValue(error.message)),
    };
  }
  return null;
}
