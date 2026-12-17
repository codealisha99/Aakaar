import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateText } from 'ai';
import { MockLanguageModelV1 } from 'ai/test';
import { z } from '../../packages/shared/node_modules/zod/index.js';
import { BudgetExceededError, DEFAULT_LIMITS, ProviderError } from '@aakaar/shared';
import {
  createOpenRouterClient,
  DEFAULT_COST_FIRST_MODEL_ID,
  DevelopmentSpendingTracker,
  GenerationBudgetTracker,
  MODEL_PRICING_REGISTRY,
  ModelExecutionService,
} from '../../packages/ai/src/index.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-final-int-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function liveMockModel(
  doGenerate: MockLanguageModelV1['doGenerate'],
  modelId = DEFAULT_COST_FIRST_MODEL_ID
): MockLanguageModelV1 {
  return new MockLanguageModelV1({
    provider: 'openrouter',
    modelId,
    doGenerate,
  });
}

describe('Final Budget Integrity Verification', () => {
  const okSchema = z.object({ ok: z.boolean() });

  it('1. supports two independent OS processes updating the same persistent development ledger without lost updates', async () => {
    const dir = await makeTempDir();
    const ledgerPath = path.join(dir, 'shared-dev-spending.json');
    const distEntry = path.resolve(process.cwd(), 'packages/ai/dist/index.js');

    const workerScript = `
      import { DevelopmentSpendingTracker } from ${JSON.stringify(distEntry)};
      const [ledgerPath, workerId] = process.argv.slice(2);
      const tracker = new DevelopmentSpendingTracker({ maxLiveSpendUsd: 1.0, persistencePath: ledgerPath });
      for (let i = 0; i < 3; i++) {
        const resId = 'res_' + workerId + '_' + i;
        await tracker.reserve({ reservationId: resId, reservedCostUsd: 0.05, executionMode: 'live' });
        await new Promise((r) => setTimeout(r, 5));
        await tracker.reconcile({ reservationId: resId, settledCostUsd: 0.02 });
      }
    `;
    const scriptPath = path.join(dir, 'worker.mjs');
    await fs.writeFile(scriptPath, workerScript, 'utf8');

    const runWorker = (id: string) =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(process.execPath, [scriptPath, ledgerPath, id], {
          stdio: 'inherit',
        });
        child.on('exit', (code) => {
          if (code === 0) resolve();
          else reject(new Error(`Worker ${id} exited with code ${code}`));
        });
      });

    await Promise.all([runWorker('A'), runWorker('B')]);

    const verifier = new DevelopmentSpendingTracker({
      maxLiveSpendUsd: 1.0,
      persistencePath: ledgerPath,
    });
    const snap = await verifier.getSnapshot();
    // 2 workers * 3 iterations * $0.02 = $0.12 exactly (no lost updates)
    expect(snap.settledSpendUsd).toBeCloseTo(0.12, 6);
    expect(snap.activeReservationCount).toBe(0);
  });

  it('2. crash recovery preserves active reservations from a live sibling process while recovering dead PID reservations', async () => {
    const dir = await makeTempDir();
    const ledgerPath = path.join(dir, 'crash-recovery.json');

    // Spawn a real live child process that stays alive briefly
    const liveChild = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 2000)'], {
      stdio: 'ignore',
    });
    try {
      await fs.writeFile(
        ledgerPath,
        JSON.stringify({
          version: 1,
          maxLiveSpendUsd: 1.0,
          settledSpendUsd: 0.1,
          recoveredReservedUsd: 0,
          activeReservations: {
            res_live_sibling: {
              id: 'res_live_sibling',
              generationId: 'gen_live',
              reservedCostUsd: 0.04,
              pid: liveChild.pid,
              createdAt: new Date().toISOString(),
            },
            res_dead_process: {
              id: 'res_dead_process',
              generationId: 'gen_dead',
              reservedCostUsd: 0.06,
              pid: 999999,
              createdAt: new Date().toISOString(),
            },
          },
          reconciledIds: [],
        }),
        'utf8'
      );

      const tracker = new DevelopmentSpendingTracker({
        maxLiveSpendUsd: 1.0,
        persistencePath: ledgerPath,
      });
      const snap = await tracker.getSnapshot();
      expect(snap.settledSpendUsd).toBeCloseTo(0.16, 6);
      expect(snap.recoveredReservedUsd).toBeCloseTo(0.06, 6);
      expect(snap.reservedSpendUsd).toBeCloseTo(0.04, 6);
      expect(snap.activeReservationCount).toBe(1);
    } finally {
      liveChild.kill();
    }
  });

  it('3. injects exact OpenRouter provider.max_price ($/1M tokens) and allow_fallbacks into outgoing Chat Completions payload and fails closed on 402/404', async () => {
    const pricing = MODEL_PRICING_REGISTRY[DEFAULT_COST_FIRST_MODEL_ID];
    const capturedBodies: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (init?.body && typeof init.body === 'string') {
        capturedBodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      return new Response(
        JSON.stringify({
          error: { message: 'No eligible provider within max_price', code: 404 },
        }),
        { status: 404, headers: { 'content-type': 'application/json' } }
      );
    });

    const client = createOpenRouterClient({
      env: { OPENROUTER_API_KEY: 'sk-or-v1-test-valid-key' },
      providerRouting: {
        maxPrice: {
          prompt: pricing.inputUsdPerMillion,
          completion: pricing.outputUsdPerMillion,
        },
        allowFallbacks: true,
      },
    });

    await expect(
      generateText({
        model: client.getModel(DEFAULT_COST_FIRST_MODEL_ID),
        prompt: 'Hello',
      })
    ).rejects.toThrow();

    expect(capturedBodies).toHaveLength(1);
    expect(capturedBodies[0].provider).toEqual({
      max_price: {
        prompt: 0.1,
        completion: 0.46,
      },
      allow_fallbacks: true,
    });
  });

  it('4. reserves request cost at configured maximum output tokens (8192 for Builder)', async () => {
    const devBudget = new DevelopmentSpendingTracker({ maxLiveSpendUsd: 1.0 });
    const genBudget = new GenerationBudgetTracker({
      generationId: 'gen_max_out',
      developmentBudget: devBudget,
    });

    const res = await genBudget.reserveDispatch({
      role: 'builder',
      executionMode: 'live',
      modelId: DEFAULT_COST_FIRST_MODEL_ID,
      estimatedInputTokens: 1000,
      maxOutputTokens: 8192,
    });

    // 1000 * 0.10/1e6 + 8192 * 0.46/1e6 = 0.0001 + 0.00376832 = 0.00386832
    expect(res.reservedCostUsd).toBeCloseTo(0.00386832, 8);
    expect(genBudget.getSnapshot().reservedCostUsd).toBeCloseTo(0.00386832, 8);
    expect(devBudget.getReservedSpendUsd()).toBeCloseTo(0.00386832, 8);
  });

  it('5. blocks Builder retry after exhausting its request allocation even when global budget has headroom', async () => {
    const service = new ModelExecutionService({ sleep: async () => {} });
    const budget = new GenerationBudgetTracker({ generationId: 'gen_builder_retry' });
    const builderLimit = DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.builder;

    const okModel = liveMockModel(async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 20, completionTokens: 10 },
      text: JSON.stringify({ ok: true }),
    }));

    // Use all but one Builder slot
    for (let i = 0; i < builderLimit - 1; i++) {
      await service.executeStructured({
        agentName: 'Builder',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'Step',
        outputSchema: okSchema,
        model: okModel,
        budgetTracker: budget,
      });
    }

    // Last Builder request fails with 429; retry is blocked because the Builder limit is exhausted
    let flakyCalls = 0;
    const flakyBuilder = liveMockModel(async () => {
      flakyCalls += 1;
      throw Object.assign(new Error('Rate limit'), { statusCode: 429 });
    });

    await expect(
      service.executeStructured({
        agentName: 'Builder',
        agentRole: 'builder',
        system: 'JSON',
        prompt: '6th fails',
        outputSchema: okSchema,
        model: flakyBuilder,
        budgetTracker: budget,
      })
    ).rejects.toThrow(BudgetExceededError);

    expect(flakyCalls).toBe(1);
    expect(budget.getSnapshot().requestsByRole.builder).toBe(builderLimit);
    expect(budget.getSnapshot().remainingGenerationRequests).toBe(
      DEFAULT_LIMITS.MAX_MODEL_REQUESTS_PER_GENERATION - builderLimit
    );
  });

  it('6. blocks QA retry after exhausting its request allocation even when global budget has headroom', async () => {
    const service = new ModelExecutionService({ sleep: async () => {} });
    const budget = new GenerationBudgetTracker({ generationId: 'gen_qa_retry' });
    const qaLimit = DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.qa;

    const okModel = liveMockModel(async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 20, completionTokens: 10 },
      text: JSON.stringify({ ok: true }),
    }));

    for (let i = 0; i < qaLimit - 1; i++) {
      await service.executeStructured({
        agentName: 'QA',
        agentRole: 'qa',
        system: 'JSON',
        prompt: 'QA',
        outputSchema: okSchema,
        model: okModel,
        budgetTracker: budget,
      });
    }

    let qaFlakyCalls = 0;
    const flakyQa = liveMockModel(async () => {
      qaFlakyCalls += 1;
      throw Object.assign(new Error('Server error'), { statusCode: 503 });
    });

    await expect(
      service.executeStructured({
        agentName: 'QA',
        agentRole: 'qa',
        system: 'JSON',
        prompt: '3rd fails',
        outputSchema: okSchema,
        model: flakyQa,
        budgetTracker: budget,
      })
    ).rejects.toThrow(BudgetExceededError);

    expect(qaFlakyCalls).toBe(1);
    expect(budget.getSnapshot().requestsByRole.qa).toBe(qaLimit);
    expect(budget.getSnapshot().remainingGenerationRequests).toBe(
      DEFAULT_LIMITS.MAX_MODEL_REQUESTS_PER_GENERATION - qaLimit
    );
  });

  it('7. ensures reservation reconciliation and release are strictly idempotent', async () => {
    const devBudget = new DevelopmentSpendingTracker({ maxLiveSpendUsd: 1.0 });
    const genBudget = new GenerationBudgetTracker({
      generationId: 'gen_idemp',
      developmentBudget: devBudget,
    });

    const res = await genBudget.reserveDispatch({
      role: 'orchestrator',
      executionMode: 'live',
      modelId: DEFAULT_COST_FIRST_MODEL_ID,
      estimatedInputTokens: 100,
      maxOutputTokens: 2048,
    });

    await genBudget.reconcileReservation(res, {
      actualRequestsUsed: 1,
      sdkSteps: 1,
      toolExecutions: 0,
      actualCostUsd: 0.0005,
    });
    // Second reconcile and subsequent release must be no-ops
    await genBudget.reconcileReservation(res, {
      actualRequestsUsed: 1,
      sdkSteps: 1,
      toolExecutions: 0,
      actualCostUsd: 0.0005,
    });
    await genBudget.releaseReservation(res);
    await devBudget.reconcile({ reservationId: res.id, settledCostUsd: 0.0005 });

    expect(genBudget.getSnapshot().totalRequestsUsed).toBe(1);
    expect(genBudget.getSnapshot().committedCostUsd).toBeCloseTo(0.0005, 8);
    expect(devBudget.getLiveSpendUsd()).toBeCloseTo(0.0005, 8);
  });
});
