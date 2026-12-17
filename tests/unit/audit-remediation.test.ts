import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import { z } from '../../packages/shared/node_modules/zod/index.js';
import { BudgetExceededError, DEFAULT_LIMITS, ProviderError } from '@aakaar/shared';
import {
  DEFAULT_COST_FIRST_MODEL_ID,
  DevelopmentSpendingTracker,
  estimateMaxRequestCostUsd,
  GenerationBudgetTracker,
  loadModelConfigs,
  ModelExecutionService,
} from '../../packages/ai/src/index.js';
import { InMemoryAakaarRepository } from '../../packages/database/src/index.js';
import { ToolRegistry } from '../../packages/tools/src/index.js';
import { GenerationWorkflowRunner } from '../../packages/workflow/src/index.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-audit-rem-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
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

describe('Audit Remediation: Atomic Reservations, Persistence & Workflow Limits', () => {
  const okSchema = z.object({ ok: z.boolean() });

  it('1. prevents two concurrent requests from reserving the final available request slot', async () => {
    const service = new ModelExecutionService();
    const budgetTracker = new GenerationBudgetTracker({
      generationId: 'gen_race_slot',
      maxGenerationRequests: 1,
      perAgentRequestLimits: { builder: 6 },
    });

    let dispatched = 0;
    const slowModel = liveMockModel(async () => {
      dispatched += 1;
      await new Promise((r) => setTimeout(r, 25));
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 20, completionTokens: 10 },
        text: JSON.stringify({ ok: true }),
      };
    });

    const results = await Promise.allSettled([
      service.executeStructured({
        agentName: 'Builder1',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'A',
        outputSchema: okSchema,
        model: slowModel,
        budgetTracker,
      }),
      service.executeStructured({
        agentName: 'Builder2',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'B',
        outputSchema: okSchema,
        model: slowModel,
        budgetTracker,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(BudgetExceededError);
    expect(dispatched).toBe(1);
  });

  it('2. prevents concurrent generations from exceeding the shared development-wide USD budget', async () => {
    // Ceiling admits one worst-case Builder reservation but not two concurrent ones.
    const builderMaxTokens = loadModelConfigs({}).builder.maxTokens;
    const oneReservationUsd = estimateMaxRequestCostUsd(DEFAULT_COST_FIRST_MODEL_ID, {
      estimatedInputTokens: 0,
      maxOutputTokens: builderMaxTokens,
    }).reservedCostUsd!;
    const devBudget = new DevelopmentSpendingTracker({ maxLiveSpendUsd: oneReservationUsd * 1.5 });
    const gen1 = new GenerationBudgetTracker({
      generationId: 'gen_c1',
      perGenerationMaxUsd: 0.25,
      developmentBudget: devBudget,
    });
    const gen2 = new GenerationBudgetTracker({
      generationId: 'gen_c2',
      perGenerationMaxUsd: 0.25,
      developmentBudget: devBudget,
    });
    const service = new ModelExecutionService();

    let calls = 0;
    const model = liveMockModel(async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 100, completionTokens: 100 },
        text: JSON.stringify({ ok: true }),
      };
    });

    const results = await Promise.allSettled([
      service.executeStructured({
        agentName: 'B1',
        agentRole: 'builder',
        system: 'JSON',
        prompt: '1',
        outputSchema: okSchema,
        model,
        budgetTracker: gen1,
      }),
      service.executeStructured({
        agentName: 'B2',
        agentRole: 'builder',
        system: 'JSON',
        prompt: '2',
        outputSchema: okSchema,
        model,
        budgetTracker: gen2,
      }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(calls).toBe(1);
  });

  it('3. failed request followed by retry consumes 2 slots total and blocks retry if budget is exhausted', async () => {
    const service = new ModelExecutionService({ sleep: async () => {} });
    const budget = new GenerationBudgetTracker({
      generationId: 'gen_retry_1',
      perAgentRequestLimits: { orchestrator: 1 },
    });

    let calls = 0;
    const flaky = liveMockModel(async () => {
      calls += 1;
      throw Object.assign(new Error('Rate limit'), { statusCode: 429 });
    });

    await expect(
      service.executeStructured({
        agentName: 'Orchestrator',
        agentRole: 'orchestrator',
        system: 'JSON',
        prompt: 'Retry blocked',
        outputSchema: okSchema,
        model: flaky,
        budgetTracker: budget,
      })
    ).rejects.toThrow(BudgetExceededError);

    // Only 1 request was dispatched; retry was blocked by orchestrator:1 limit
    expect(calls).toBe(1);
    expect(budget.getSnapshot().totalRequestsUsed).toBe(1);
  });

  it('4. timeout during retry backoff preserves failed request accounting in budgetTracker', async () => {
    const service = new ModelExecutionService();
    const budget = new GenerationBudgetTracker({
      generationId: 'gen_backoff_timeout',
      perAgentRequestLimits: { orchestrator: 2 },
    });

    const flaky = liveMockModel(async () => {
      throw Object.assign(new Error('Rate limit'), { statusCode: 429 });
    });

    await expect(
      service.executeStructured({
        agentName: 'Orchestrator',
        agentRole: 'orchestrator',
        system: 'JSON',
        prompt: 'Timeout during backoff',
        outputSchema: okSchema,
        model: flaky,
        modelConfigOverrides: { timeoutMs: 30 },
        retryPolicy: { maxRetries: 1, baseDelayMs: 500, maxDelayMs: 500 },
        budgetTracker: budget,
      })
    ).rejects.toThrow(ProviderError);

    expect(budget.getSnapshot().totalRequestsUsed).toBe(1);
    expect(budget.getSnapshot().unknownCostRequests).toBe(1);
  });

  it('5. cancellation during retry backoff preserves failed request accounting', async () => {
    const service = new ModelExecutionService();
    const budget = new GenerationBudgetTracker({
      generationId: 'gen_backoff_cancel',
      perAgentRequestLimits: { orchestrator: 2 },
    });
    const controller = new AbortController();

    const flaky = liveMockModel(async () => {
      setTimeout(() => controller.abort(new DOMException('Cancelled', 'AbortError')), 15);
      throw Object.assign(new Error('Server error'), { statusCode: 503 });
    });

    await expect(
      service.executeStructured({
        agentName: 'Orchestrator',
        agentRole: 'orchestrator',
        system: 'JSON',
        prompt: 'Cancel during backoff',
        outputSchema: okSchema,
        model: flaky,
        abortSignal: controller.signal,
        retryPolicy: { maxRetries: 1, baseDelayMs: 500, maxDelayMs: 500 },
        budgetTracker: budget,
      })
    ).rejects.toThrow(ProviderError);

    expect(budget.getSnapshot().totalRequestsUsed).toBe(1);
  });

  it('6. recovers incomplete spending reservations after a server restart and supports intentional reset', async () => {
    const dir = await makeTempDir();
    const ledgerPath = path.join(dir, 'dev-spending.json');

    // Simulate an incomplete reservation left behind by a dead PID (999999)
    await fs.writeFile(
      ledgerPath,
      JSON.stringify({
        version: 1,
        maxLiveSpendUsd: 1.0,
        settledSpendUsd: 0.1,
        recoveredReservedUsd: 0,
        activeReservations: {
          res_crashed: {
            id: 'res_crashed',
            generationId: 'gen_old',
            reservedCostUsd: 0.05,
            pid: 999999,
            createdAt: new Date().toISOString(),
          },
        },
        reconciledIds: [],
      }),
      'utf8'
    );

    const restartedTracker = new DevelopmentSpendingTracker({
      maxLiveSpendUsd: 1.0,
      persistencePath: ledgerPath,
    });
    const snap = await restartedTracker.getSnapshot();
    expect(snap.settledSpendUsd).toBeCloseTo(0.15, 6);
    expect(snap.recoveredReservedUsd).toBeCloseTo(0.05, 6);
    expect(snap.activeReservationCount).toBe(0);

    await restartedTracker.reset();
    const afterReset = await restartedTracker.getSnapshot();
    expect(afterReset.settledSpendUsd).toBe(0);
    expect(afterReset.remainingLiveSpendUsd).toBe(1.0);
  });

  it('7. unknown-cost failed request reconciles conservatively without permanently poisoning the tracker', async () => {
    const devBudget = new DevelopmentSpendingTracker({ maxLiveSpendUsd: 1.0 });
    const genBudget = new GenerationBudgetTracker({
      generationId: 'gen_transient_429',
      developmentBudget: devBudget,
    });
    const service = new ModelExecutionService();

    let attempt = 0;
    const model = liveMockModel(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw Object.assign(new Error('Rate limit'), { statusCode: 429 });
      }
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 100, completionTokens: 50 },
        text: JSON.stringify({ ok: true }),
      };
    });

    await expect(
      service.executeStructured({
        agentName: 'Orchestrator',
        agentRole: 'orchestrator',
        system: 'JSON',
        prompt: 'First fails',
        outputSchema: okSchema,
        model,
        retryPolicy: { maxRetries: 0 },
        budgetTracker: genBudget,
      })
    ).rejects.toThrow(ProviderError);

    // Subsequent live request is NOT poisoned and succeeds
    const second = await service.executeStructured({
      agentName: 'Orchestrator',
      agentRole: 'orchestrator',
      system: 'JSON',
      prompt: 'Second succeeds',
      outputSchema: okSchema,
      model,
      retryPolicy: { maxRetries: 0 },
      budgetTracker: genBudget,
    });
    expect(second.output.ok).toBe(true);
    expect(genBudget.getSnapshot().unknownCostRequests).toBe(1);
    expect(devBudget.getLiveSpendUsd()).toBeGreaterThan(0);
  });

  it('8. reconciles actual provider-reported cost over estimated cost', async () => {
    const devBudget = new DevelopmentSpendingTracker({ maxLiveSpendUsd: 1.0 });
    const genBudget = new GenerationBudgetTracker({
      generationId: 'gen_actual_cost',
      developmentBudget: devBudget,
    });
    const service = new ModelExecutionService();

    const modelWithProviderCost = liveMockModel(async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 1000, completionTokens: 1000 },
      providerMetadata: {
        openrouter: { usage: { cost: 0.00042 } },
      },
      text: JSON.stringify({ ok: true }),
    }));

    const res = await service.executeStructured({
      agentName: 'Orchestrator',
      agentRole: 'orchestrator',
      system: 'JSON',
      prompt: 'Actual cost',
      outputSchema: okSchema,
      model: modelWithProviderCost,
      budgetTracker: genBudget,
    });

    expect(res.telemetry.actualCostUsd).toBeCloseTo(0.00042, 8);
    expect(genBudget.getSnapshot().totalActualCostUsd).toBeCloseTo(0.00042, 8);
    expect(devBudget.getLiveSpendUsd()).toBeCloseTo(0.00042, 8);
  });

  it('9. enforces per-agent limits independently (qa exhausted at its DEFAULT_LIMITS allocation)', async () => {
    const service = new ModelExecutionService();
    const budget = new GenerationBudgetTracker({ generationId: 'gen_per_agent' });
    const model = liveMockModel(async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 10, completionTokens: 10 },
      text: JSON.stringify({ ok: true }),
    }));

    for (let i = 0; i < DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.qa; i++) {
      await service.executeStructured({
        agentName: 'QA',
        agentRole: 'qa',
        system: 'JSON',
        prompt: 'QA',
        outputSchema: okSchema,
        model,
        budgetTracker: budget,
      });
    }
    await expect(
      service.executeStructured({
        agentName: 'QA',
        agentRole: 'qa',
        system: 'JSON',
        prompt: 'QA over budget',
        outputSchema: okSchema,
        model,
        budgetTracker: budget,
      })
    ).rejects.toThrow(BudgetExceededError);
  });

  it('10. completes initial + two workflow repairs + final QA within the per-generation request budget', async () => {
    const repo = new InMemoryAakaarRepository();
    const registry = new ToolRegistry();
    const project = await repo.createProject({
      name: 'Budget Workflow Test',
      businessSpec: {
        businessName: 'Budget Bakery',
        industry: 'Bakery',
        description: 'Fresh loaves',
        targetAudience: 'Locals',
        brandTone: 'Warm',
        pagesRequested: ['/'],
        productsOrServices: [{ name: 'Loaf', description: 'Crusty' }],
      },
    });
    const gen = await repo.createGeneration({ projectId: project.id });

    const orchModel = liveMockModel(async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 50, completionTokens: 30 },
      text: JSON.stringify({
        decision: 'delegate',
        agent: 'designer',
        task: 'Design site',
        reason: 'Start with design',
      }),
    }));
    const desModel = liveMockModel(async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 100, completionTokens: 100 },
      text: JSON.stringify({
        version: 1,
        designDirection: 'Warm',
        brandInterpretation: 'Craft',
        colorTokens: {
          primary: '#111',
          secondary: '#222',
          accent: '#333',
          background: '#fff',
          surface: '#eee',
          textPrimary: '#000',
          textSecondary: '#444',
        },
        typography: { headingFont: 'Serif', bodyFont: 'Sans', scale: { h1: '2rem' } },
        spacingSystem: { unit: '4px', sectionPadding: '40px', containerMaxWidth: '1200px' },
        pageStructure: [{ route: '/', title: 'Home', sections: [{ name: 'Hero', purpose: 'Welcome', contentSummary: 'Bakery' }] }],
        componentSpecifications: [],
        responsiveRules: ['Mobile'],
        interactionRequirements: ['Nav'],
        accessibilityRequirements: ['Alt'],
      }),
    }));
    const buildModel = liveMockModel(async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 150, completionTokens: 150 },
      text: JSON.stringify({
        filesCreated: ['index.html'],
        filesModified: [],
        dependenciesAdded: [],
        buildResult: { success: true, exitCode: 0, summary: 'Built' },
        errorsEncountered: [],
        remainingWork: [],
      }),
    }));
    let qaCalls = 0;
    const qaModel = liveMockModel(async () => {
      qaCalls += 1;
      const passed = qaCalls >= 3;
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 80, completionTokens: 60 },
        text: JSON.stringify({
          status: passed ? 'passed' : 'failed',
          summary: passed ? 'All good' : 'Fix contrast',
          issues: passed
            ? []
            : [
                {
                  severity: 'high',
                  category: 'visual',
                  description: 'Low contrast',
                  affected_page: '/',
                  suggested_fix: 'Darken text',
                },
              ],
        }),
      };
    });

    const runner = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: registry,
      models: {
        orchestrator: orchModel,
        designer: desModel,
        builder: buildModel,
        qa: qaModel,
      },
    });

    const finalGen = await runner.run({ generationId: gen.id, projectId: project.id });
    expect(finalGen.status).toBe('completed');
    expect(finalGen.repairAttempts).toBe(2);
    expect(qaCalls).toBe(3);
  });

  it('11 & 12. dispatches zero model requests when budget exhausted, zero live spend in simulation, and normalizes ./index.html vs index.html', async () => {
    const budget = new GenerationBudgetTracker({
      generationId: 'gen_zero_dispatch',
      maxGenerationRequests: 0,
    });
    const service = new ModelExecutionService();
    const spy = vi.fn();
    const model = liveMockModel(async () => {
      spy();
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 10, completionTokens: 10 },
        text: JSON.stringify({ ok: true }),
      };
    });

    await expect(
      service.executeStructured({
        agentName: 'Builder',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'Blocked',
        outputSchema: okSchema,
        model,
        budgetTracker: budget,
      })
    ).rejects.toThrow(BudgetExceededError);
    expect(spy).not.toHaveBeenCalled();

    // Simulation mode does not consume live USD or requests when enforceInSimulation is false
    const devBudget = new DevelopmentSpendingTracker({ maxLiveSpendUsd: 0.0001 });
    const simBudget = new GenerationBudgetTracker({
      generationId: 'gen_sim_zero',
      developmentBudget: devBudget,
      enforceInSimulation: false,
    });
    const simModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 50000, completionTokens: 50000 },
        text: JSON.stringify({ ok: true }),
      }),
    });
    await service.executeStructured({
      agentName: 'Builder',
      agentRole: 'builder',
      system: 'JSON',
      prompt: 'Sim',
      outputSchema: okSchema,
      model: simModel,
      budgetTracker: simBudget,
    });
    expect(devBudget.getLiveSpendUsd()).toBe(0);

    // Path normalization: ./index.html and index.html serialize writes
    const registry = new ToolRegistry();
    const events: string[] = [];
    registry.register({
      name: 'write_file',
      description: 'Write',
      inputSchema: z.object({ path: z.string(), content: z.string() }),
      allowedAgents: ['builder'],
      execute: async (input) => {
        events.push(`start:${input.path}`);
        await new Promise((r) => setTimeout(r, 15));
        events.push(`end:${input.path}`);
        return { ok: true };
      },
    });
    const tools = registry.toAISDKTools({
      agentRole: 'builder',
      generationId: 'gen_norm',
      projectId: 'p1',
    });
    await Promise.all([
      tools.write_file.execute!({ path: './index.html', content: 'a' }, { toolCallId: '1', messages: [] }),
      tools.write_file.execute!({ path: 'index.html', content: 'b' }, { toolCallId: '2', messages: [] }),
    ]);
    expect(events.indexOf('end:./index.html')).toBeLessThan(events.indexOf('start:index.html'));
  });
});
