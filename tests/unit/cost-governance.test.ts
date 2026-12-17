import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import { z } from '../../packages/shared/node_modules/zod/index.js';
import {
  BudgetExceededError,
  DEFAULT_LIMITS,
  ProviderError,
} from '@aakaar/shared';
import {
  DEFAULT_COST_FIRST_MODEL_ID,
  DEFAULT_RETRY_POLICY,
  DevelopmentSpendingTracker,
  estimateMaxRequestCostUsd,
  estimateModelCostUsd,
  GenerationBudgetTracker,
  getModelConfigForRole,
  loadModelConfigs,
  MODEL_PRICING_REGISTRY,
  ModelExecutionService,
} from '../../packages/ai/src/index.js';
import { boundToolOutput, ToolRegistry } from '../../packages/tools/src/index.js';

function makeLiveLikeMockModel(
  modelId: string,
  doGenerate: MockLanguageModelV1['doGenerate']
): MockLanguageModelV1 {
  return new MockLanguageModelV1({
    provider: 'openrouter',
    modelId,
    doGenerate,
  });
}

describe('Cost-First Model Configuration & Cost Governance', () => {
  it('1. configures deepseek/deepseek-v4.1-flash-1214 centrally for all four agents and supports overrides', () => {
    const configs = loadModelConfigs({});
    expect(DEFAULT_COST_FIRST_MODEL_ID).toBe('deepseek/deepseek-v4.1-flash-1214');
    expect(configs.orchestrator.modelId).toBe('deepseek/deepseek-v4.1-flash-1214');
    expect(configs.designer.modelId).toBe('deepseek/deepseek-v4.1-flash-1214');
    expect(configs.builder.modelId).toBe('deepseek/deepseek-v4.1-flash-1214');
    expect(configs.qa.modelId).toBe('deepseek/deepseek-v4.1-flash-1214');

    const roleLimits = DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS;
    expect(configs.orchestrator.maxSteps).toBe(roleLimits.orchestrator);
    expect(configs.designer.maxSteps).toBe(roleLimits.designer);
    // Builder maxSteps is the per-run tool-loop cap; the role budget spans the initial build plus repairs.
    expect(configs.builder.maxSteps).toBeLessThanOrEqual(roleLimits.builder);
    expect(configs.qa.maxSteps).toBeLessThanOrEqual(roleLimits.qa); // per-run cap; role budget spans repairs
    expect(DEFAULT_RETRY_POLICY.maxRetries).toBe(1);

    const overridden = getModelConfigForRole('builder', undefined, {
      AAKAAR_DEFAULT_MODEL: 'openai/gpt-4o-mini',
    });
    expect(overridden.modelId).toBe('openai/gpt-4o-mini');

    const pricing = MODEL_PRICING_REGISTRY[DEFAULT_COST_FIRST_MODEL_ID];
    expect(pricing).toBeDefined();
    expect(pricing.supportsToolCalling).toBe(true);
    expect(pricing.supportsParallelToolCalls).toBe(true);
    expect(pricing.supportsStructuredOutput).toBe(true);
  });

  it('2. enforces shared generation request budget and per-agent limits without resetting between agents', async () => {
    const service = new ModelExecutionService();
    const budgetTracker = new GenerationBudgetTracker({
      generationId: 'gen_budget_1',
    });
    const schema = z.object({ ok: z.boolean() });
    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 100, completionTokens: 50 },
        text: JSON.stringify({ ok: true }),
      }),
    });
    const roleLimits = DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS;
    const dispatch = (agentName: string, agentRole: 'orchestrator' | 'designer' | 'builder' | 'qa') =>
      service.executeStructured({
        agentName,
        agentRole,
        system: 'Return JSON',
        prompt: agentName,
        outputSchema: schema,
        model: mockModel,
        budgetTracker,
      });

    // Each role's own allocation is exhausted, one request at a time, without resetting between agents.
    for (const [agentName, role] of [
      ['Orchestrator', 'orchestrator'],
      ['Designer', 'designer'],
      ['Builder', 'builder'],
      ['QA', 'qa'],
    ] as const) {
      for (let i = 0; i < roleLimits[role]; i++) {
        await dispatch(agentName, role);
      }
      await expect(dispatch(agentName, role)).rejects.toThrow(BudgetExceededError);
    }

    const roleTotal = Object.values(roleLimits).reduce((sum, n) => sum + n, 0);
    const snap = budgetTracker.getSnapshot();
    expect(snap.totalRequestsUsed).toBe(roleTotal);
    expect(snap.remainingGenerationRequests).toBe(
      DEFAULT_LIMITS.MAX_MODEL_REQUESTS_PER_GENERATION - roleTotal
    );

    // The shared generation budget also binds on its own, independent of role allocations.
    const globalBudget = new GenerationBudgetTracker({
      generationId: 'gen_budget_global',
      maxGenerationRequests: 2,
    });
    const globalDispatch = () =>
      service.executeStructured({
        agentName: 'Orchestrator',
        agentRole: 'orchestrator',
        system: 'Return JSON',
        prompt: 'global',
        outputSchema: schema,
        model: mockModel,
        budgetTracker: globalBudget,
      });
    await globalDispatch();
    await globalDispatch();
    await expect(globalDispatch()).rejects.toThrow(BudgetExceededError);
  });

  it('3. counts sequential tool rounds as model requests while tool executions are NOT counted as model requests', async () => {
    const service = new ModelExecutionService();
    const budgetTracker = new GenerationBudgetTracker({ generationId: 'gen_seq_tools' });
    const registry = new ToolRegistry();
    let toolRuns = 0;
    registry.register({
      name: 'read_item',
      description: 'Read an item',
      inputSchema: z.object({ key: z.string() }),
      allowedAgents: ['builder'],
      execute: async (input) => {
        toolRuns += 1;
        return { key: input.key, value: 'data' };
      },
    });

    let step = 0;
    const model = new MockLanguageModelV1({
      doGenerate: async () => {
        step += 1;
        if (step === 1) {
          // Parallel tool calls in step 1 (2 tool executions, 1 model request)
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'tool-calls',
            usage: { promptTokens: 50, completionTokens: 20 },
            toolCalls: [
              {
                toolCallType: 'function',
                toolCallId: 'tc_1',
                toolName: 'read_item',
                args: JSON.stringify({ key: 'a' }),
              },
              {
                toolCallType: 'function',
                toolCallId: 'tc_2',
                toolName: 'read_item',
                args: JSON.stringify({ key: 'b' }),
              },
            ],
          };
        }
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 80, completionTokens: 30 },
          text: JSON.stringify({ done: true }),
        };
      },
    });

    const result = await service.executeStructured({
      agentName: 'Builder',
      agentRole: 'builder',
      system: 'Return JSON',
      prompt: 'Read a and b',
      outputSchema: z.object({ done: z.boolean() }),
      model,
      tools: registry.toAISDKTools({
        agentRole: 'builder',
        generationId: 'gen_seq_tools',
        projectId: 'proj_1',
      }),
      budgetTracker,
    });

    expect(result.output).toEqual({ done: true });
    expect(toolRuns).toBe(2);
    expect(result.telemetry.stepsUsed).toBe(2);
    expect(result.telemetry.modelCalls).toBe(2);
    expect(result.telemetry.toolCallCount).toBe(2);
    expect(budgetTracker.getSnapshot().totalRequestsUsed).toBe(2);
    expect(budgetTracker.getSnapshot().totalToolExecutions).toBe(2);
  });

  it('4. retries consume the shared budget and stop at maxRetries=1', async () => {
    const service = new ModelExecutionService({
      sleep: async () => {},
    });
    const budgetTracker = new GenerationBudgetTracker({
      generationId: 'gen_retry_budget',
      perAgentRequestLimits: { orchestrator: 2 },
    });

    let calls = 0;
    const flakyModel = new MockLanguageModelV1({
      doGenerate: async () => {
        calls += 1;
        if (calls === 1) {
          throw Object.assign(new Error('Rate limit'), { statusCode: 429 });
        }
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 30, completionTokens: 15 },
          text: JSON.stringify({ ok: true }),
        };
      },
    });

    const res = await service.executeStructured({
      agentName: 'Orchestrator',
      agentRole: 'orchestrator',
      system: 'Return JSON',
      prompt: 'Test retry',
      outputSchema: z.object({ ok: z.boolean() }),
      model: flakyModel,
      budgetTracker,
    });

    expect(res.output.ok).toBe(true);
    expect(res.telemetry.retryCount).toBe(1);
    expect(res.telemetry.modelCalls).toBe(2);
    expect(budgetTracker.getSnapshot().totalRequestsUsed).toBe(2);
    expect(budgetTracker.getSnapshot().totalRetries).toBe(1);
    expect(budgetTracker.getRemainingRequests('orchestrator')).toBe(0);
  });

  it('5. tracks estimated cost, enforces per-generation and development-wide live ceilings, and fails conservatively on missing cost metadata', async () => {
    const service = new ModelExecutionService();
    const schema = z.object({ ok: z.boolean() });
    const modelId = DEFAULT_COST_FIRST_MODEL_ID;
    const builderMaxTokens = loadModelConfigs({}).builder.maxTokens;

    // Worst-case reservation for one Builder request (output side bounded by the configured maxTokens).
    const worstCaseUsd = estimateMaxRequestCostUsd(modelId, {
      estimatedInputTokens: 0,
      maxOutputTokens: builderMaxTokens,
    }).reservedCostUsd!;
    // 1000 input + 2000 output on deepseek-v4.1-flash-1214 = 0.0001 + 0.00092 = 0.00102
    const actualSpendUsd = estimateModelCostUsd(modelId, {
      promptTokens: 1000,
      completionTokens: 2000,
      totalTokens: 3000,
    }).estimatedCostUsd!;

    // Per-generation ceiling admits one worst-case reservation and leaves room after the real spend.
    const perGenerationMaxUsd = worstCaseUsd * 2;
    // Development ceiling admits exactly one worst-case reservation before the first call, but not
    // after that call's real spend has been committed.
    const devBudget = new DevelopmentSpendingTracker({
      maxLiveSpendUsd: worstCaseUsd + actualSpendUsd / 2,
    });
    const gen1Budget = new GenerationBudgetTracker({
      generationId: 'gen_cost_1',
      perGenerationMaxUsd: worstCaseUsd / 2,
      developmentBudget: devBudget,
    });
    const gen2Budget = new GenerationBudgetTracker({
      generationId: 'gen_cost_2',
      perGenerationMaxUsd,
      developmentBudget: devBudget,
    });
    const liveModel = makeLiveLikeMockModel(modelId, async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 1000, completionTokens: 2000 },
      text: JSON.stringify({ ok: true }),
    }));

    // Per-generation ceiling: a single worst-case reservation does not fit under half of it.
    await expect(
      service.executeStructured({
        agentName: 'Builder',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'Per-generation blocked',
        outputSchema: schema,
        model: liveModel,
        budgetTracker: gen1Budget,
      })
    ).rejects.toThrow(BudgetExceededError);

    const res1 = await service.executeStructured({
      agentName: 'Builder',
      agentRole: 'builder',
      system: 'JSON',
      prompt: 'Build',
      outputSchema: schema,
      model: liveModel,
      budgetTracker: gen2Budget,
    });

    expect(res1.telemetry.executionMode).toBe('live');
    expect(res1.telemetry.estimatedCostUsd).toBeCloseTo(actualSpendUsd, 6);
    expect(res1.telemetry.remainingUsdBudget).toBeCloseTo(perGenerationMaxUsd - actualSpendUsd, 5);

    // Next dispatch: per-generation headroom remains, but development remaining (worstCase - spend/2) is below one reservation
    const spy = vi.fn();
    const blockedModel = makeLiveLikeMockModel('deepseek/deepseek-v4.1-flash-1214', async () => {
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
        outputSchema: schema,
        model: blockedModel,
        budgetTracker: gen2Budget,
      })
    ).rejects.toThrow(BudgetExceededError);
    expect(spy).not.toHaveBeenCalled();

    // Unknown model pricing fails closed before dispatch when explicitRiskAllowanceUsd is not set
    const unknownBudget = new GenerationBudgetTracker({
      generationId: 'gen_unknown_pricing',
    });
    const unpricedModel = makeLiveLikeMockModel('custom/unpriced-model', async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 100, completionTokens: 50 },
      text: JSON.stringify({ ok: true }),
    }));

    await expect(
      service.executeStructured({
        agentName: 'Builder',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'Should fail closed',
        outputSchema: schema,
        model: unpricedModel,
        modelConfigOverrides: { modelId: 'custom/unpriced-model' },
        budgetTracker: unknownBudget,
      })
    ).rejects.toThrow(BudgetExceededError);

    expect(estimateModelCostUsd('unknown/model', { promptTokens: 10, completionTokens: 10, totalTokens: 20 }).status).toBe('unknown_model_pricing');
  });

  it('6. simulation mode makes zero live requests and consumes zero live USD budget', async () => {
    const devBudget = new DevelopmentSpendingTracker({ maxLiveSpendUsd: 0.0001 });
    const simBudget = new GenerationBudgetTracker({
      generationId: 'gen_sim',
      developmentBudget: devBudget,
    });
    const service = new ModelExecutionService();
    const simModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 50000, completionTokens: 50000 },
        text: JSON.stringify({ ok: true }),
      }),
    });

    const res = await service.executeStructured({
      agentName: 'Builder',
      agentRole: 'builder',
      system: 'JSON',
      prompt: 'Simulate',
      outputSchema: z.object({ ok: z.boolean() }),
      model: simModel,
      budgetTracker: simBudget,
    });

    expect(res.telemetry.executionMode).toBe('simulation');
    expect(res.telemetry.costEstimationStatus).toBe('simulation');
    expect(devBudget.getLiveSpendUsd()).toBe(0);
  });

  it('7. serializes conflicting writes and build barriers while allowing parallel reads, detects repeated calls, and bounds tool output', async () => {
    const registry = new ToolRegistry();
    const events: string[] = [];

    registry.register({
      name: 'read_file',
      description: 'Read',
      inputSchema: z.object({ path: z.string() }),
      allowedAgents: ['builder'],
      execute: async (input) => {
        events.push(`read:start:${input.path}`);
        await new Promise((r) => setTimeout(r, 15));
        events.push(`read:end:${input.path}`);
        return { path: input.path, content: 'x'.repeat(20000) };
      },
    });
    registry.register({
      name: 'write_file',
      description: 'Write',
      inputSchema: z.object({ path: z.string(), content: z.string() }),
      allowedAgents: ['builder'],
      execute: async (input) => {
        events.push(`write:start:${input.path}`);
        await new Promise((r) => setTimeout(r, 20));
        events.push(`write:end:${input.path}`);
        return { path: input.path, written: true };
      },
    });
    registry.register({
      name: 'run_build',
      description: 'Build',
      inputSchema: z.object({}),
      allowedAgents: ['builder'],
      execute: async () => {
        events.push('build:start');
        await new Promise((r) => setTimeout(r, 10));
        events.push('build:end');
        return { success: true };
      },
    });

    const tools = registry.toAISDKTools({
      agentRole: 'builder',
      generationId: 'gen_conc',
      projectId: 'proj_1',
      maxIdenticalToolCalls: 2,
      maxToolOutputChars: 500,
    });

    // Conflicting writes to same path + build barrier must serialize
    await Promise.all([
      tools.write_file.execute!({ path: 'index.html', content: 'v1' }, { toolCallId: '1', messages: [] }),
      tools.write_file.execute!({ path: 'index.html', content: 'v2' }, { toolCallId: '2', messages: [] }),
      tools.run_build.execute!({}, { toolCallId: '3', messages: [] }),
    ]);

    const firstWriteEnd = events.indexOf('write:end:index.html');
    const secondWriteStart = events.indexOf('write:start:index.html', firstWriteEnd);
    const buildStart = events.indexOf('build:start');
    const buildEnd = events.indexOf('build:end');
    expect(firstWriteEnd).toBeGreaterThan(-1);
    expect(secondWriteStart).toBeGreaterThan(firstWriteEnd);
    // Build barrier must not overlap with writes
    const firstWriteStart = events.indexOf('write:start:index.html');
    const lastWriteEnd = events.lastIndexOf('write:end:index.html');
    expect(buildEnd < firstWriteStart || buildStart > lastWriteEnd).toBe(true);

    // Bounded tool output & repeated identical tool call detection
    const r1 = (await tools.read_file.execute!(
      { path: 'big.txt' },
      { toolCallId: '4', messages: [] }
    )) as { truncated?: boolean };
    expect(r1.truncated).toBe(true);

    await tools.read_file.execute!({ path: 'big.txt' }, { toolCallId: '5', messages: [] });
    const r3 = (await tools.read_file.execute!(
      { path: 'big.txt' },
      { toolCallId: '6', messages: [] }
    )) as { errorCode?: string };
    expect(r3.errorCode).toBe('REPEATED_TOOL_CALL');

    const bounded = boundToolOutput('a'.repeat(1000), 100) as string;
    expect(bounded.length).toBeLessThan(200);
  });

  it('8. enforces timeout and caller cancellation', async () => {
    const service = new ModelExecutionService();
    const slowModel = new MockLanguageModelV1({
      doGenerate: async ({ abortSignal }) =>
        new Promise((_, reject) => {
          abortSignal?.addEventListener('abort', () => {
            reject(abortSignal.reason ?? new DOMException('Aborted', 'AbortError'));
          });
        }),
    });

    await expect(
      service.executeStructured({
        agentName: 'Builder',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'Timeout test',
        outputSchema: z.object({ ok: z.boolean() }),
        model: slowModel,
        modelConfigOverrides: { timeoutMs: 25 },
        retryPolicy: { maxRetries: 0 },
      })
    ).rejects.toThrow(ProviderError);

    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('User cancelled', 'AbortError')), 15);
    await expect(
      service.executeStructured({
        agentName: 'Builder',
        agentRole: 'builder',
        system: 'JSON',
        prompt: 'Cancel test',
        outputSchema: z.object({ ok: z.boolean() }),
        model: slowModel,
        abortSignal: controller.signal,
        retryPolicy: { maxRetries: 0 },
      })
    ).rejects.toThrow(ProviderError);
  });
});
