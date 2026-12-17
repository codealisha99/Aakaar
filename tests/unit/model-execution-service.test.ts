import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import { z } from '../../packages/shared/node_modules/zod/index.js';
import {
  ModelExecutionService,
  type ModelExecutionTelemetry,
  type ModelProvider,
} from '../../packages/ai/src/index.js';
import {
  BuilderAgent,
  DesignerAgent,
  OrchestratorAgent,
  QAAgent,
} from '../../packages/agents/src/index.js';
import { InMemoryAakaarRepository } from '../../packages/database/src/index.js';
import {
  PathTraversalError,
  PermissionDeniedError,
  ProviderError,
  ValidationError,
} from '@aakaar/shared';
import { createDefaultToolRegistry, ToolRegistry } from '../../packages/tools/src/index.js';
import { GenerationWorkflowRunner } from '../../packages/workflow/src/index.js';
import { createSimulationModelsForSpec } from '../../apps/api/src/simulation-models.js';

const sampleBusinessSpec = {
  businessName: 'Single Step Bakery',
  industry: 'Bakery',
  description: 'Artisan bread and pastries',
  targetAudience: 'Local neighbors',
  brandTone: 'Warm',
  pagesRequested: ['home'],
  productsOrServices: [{ name: 'Sourdough', description: 'Crusty loaf' }],
};

function createMockModelFromText(payload: unknown, usage = { promptTokens: 20, completionTokens: 10 }) {
  return new MockLanguageModelV1({
    doGenerate: async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage,
      text: JSON.stringify(payload),
    }),
  });
}

describe('ModelExecutionService & Execution Foundation', () => {
  it('1. executes structured output through ModelExecutionService', async () => {
    const schema = z.object({ greeting: z.string(), count: z.number() });
    const service = new ModelExecutionService();
    const model = createMockModelFromText({ greeting: 'hello', count: 3 });

    const result = await service.executeStructured({
      agentName: 'TestAgent',
      agentRole: 'orchestrator',
      system: 'Respond with JSON.',
      prompt: 'Say hello',
      outputSchema: schema,
      model,
    });

    expect(result.output).toEqual({ greeting: 'hello', count: 3 });
    expect(result.telemetry.outcome).toBe('succeeded');
    expect(result.telemetry.executionMode).toBe('simulation');
    expect(result.telemetry.provider).toBe('mock');
    expect(result.telemetry.stepsUsed).toBe(1);
    expect(result.telemetry.usage).toEqual({
      promptTokens: 20,
      completionTokens: 10,
      totalTokens: 30,
    });
  });

  it('2. executes all four agents through the shared ModelExecutionService', async () => {
    const recordedTelemetry: ModelExecutionTelemetry[] = [];
    const sharedService = new ModelExecutionService({
      onTelemetry: (t) => recordedTelemetry.push(t),
    });
    const executeSpy = vi.spyOn(sharedService, 'executeStructured');
    const registry = createDefaultToolRegistry();
    const repo = new InMemoryAakaarRepository();

    const orchestrator = new OrchestratorAgent();
    const designer = new DesignerAgent();
    const builder = new BuilderAgent();
    const qa = new QAAgent();

    await orchestrator.execute(
      {
        generationId: 'gen_1',
        projectId: 'proj_1',
        iteration: 1,
        repairAttempts: 0,
        maxRepairAttempts: 2,
        hasDesignSpec: false,
        hasBuild: false,
        goal: 'Build site',
      },
      {
        model: createMockModelFromText({
          decision: 'delegate',
          agent: 'designer',
          task: 'Design site',
          reason: 'Need design',
          expected_output: 'DesignSpecification',
        }),
        modelExecutionService: sharedService,
        toolRegistry: registry,
        toolContext: { generationId: 'gen_1', projectId: 'proj_1', store: repo },
      }
    );

    const simModels = createSimulationModelsForSpec(sampleBusinessSpec, 'Build bakery site');

    const designerResult = await designer.execute(
      {
        generationId: 'gen_1',
        projectId: 'proj_1',
        taskDescription: 'Design site',
        businessSpec: sampleBusinessSpec,
      },
      {
        model: simModels.designer,
        modelExecutionService: sharedService,
        toolRegistry: registry,
        toolContext: { generationId: 'gen_1', projectId: 'proj_1', store: repo },
      }
    );

    await builder.execute(
      {
        generationId: 'gen_1',
        projectId: 'proj_1',
        taskDescription: 'Build site',
        businessSpec: sampleBusinessSpec,
        designSpec: designerResult.output,
      },
      {
        model: createMockModelFromText({
          filesCreated: ['index.html'],
          filesModified: [],
          dependenciesAdded: [],
          buildResult: { success: true, exitCode: 0, summary: 'Built' },
          errorsEncountered: [],
          remainingWork: [],
        }),
        modelExecutionService: sharedService,
        toolRegistry: registry,
        toolContext: { generationId: 'gen_1', projectId: 'proj_1', store: repo },
      }
    );

    await qa.execute(
      {
        generationId: 'gen_1',
        projectId: 'proj_1',
        taskDescription: 'Verify site',
        requirementsSummary: 'Bakery site',
      },
      {
        model: createMockModelFromText({
          status: 'passed',
          summary: 'All checks passed',
          issues: [],
        }),
        modelExecutionService: sharedService,
        toolRegistry: registry,
        toolContext: { generationId: 'gen_1', projectId: 'proj_1', store: repo },
      }
    );

    expect(executeSpy).toHaveBeenCalledTimes(4);
    expect(recordedTelemetry.map((t) => t.agentRole)).toEqual([
      'orchestrator',
      'designer',
      'builder',
      'qa',
    ]);
  });

  it('3. preserves Designer single-step execution when maxSteps is 1 in workflow', async () => {
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({
      name: 'Single Step Bakery',
      businessSpec: sampleBusinessSpec,
    });
    const generation = await repo.createGeneration({ projectId: project.id });
    await repo.updateGenerationStatus(generation.id, 'planning');
    const registry = createDefaultToolRegistry();

    const telemetryEvents: ModelExecutionTelemetry[] = [];
    const executionService = new ModelExecutionService({
      onTelemetry: (t) => telemetryEvents.push(t),
    });

    const simModels = createSimulationModelsForSpec(sampleBusinessSpec, 'Create design spec');

    const runner = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: registry,
      modelExecutionService: executionService,
      models: { designer: simModels.designer },
    });

    await runner.executeDesignerStep(generation.id, project.id, 'Create design spec');

    expect(telemetryEvents).toHaveLength(1);
    expect(telemetryEvents[0]?.agentRole).toBe('designer');
    expect(telemetryEvents[0]?.stepsUsed).toBe(1);
    expect(telemetryEvents[0]?.modelCalls).toBe(1);
  });

  it('4. preserves Builder multi-step tool execution', async () => {
    const toolRegistry = new ToolRegistry();
    const writtenFiles: Record<string, string> = {};
    toolRegistry.register({
      name: 'write_file',
      description: 'Write a file',
      allowedAgents: ['builder'],
      inputSchema: z.object({ path: z.string(), content: z.string() }),
      execute: async (input) => {
        writtenFiles[input.path] = input.content;
        return { written: input.path };
      },
    });

    let callIndex = 0;
    const multiStepBuilderModel = new MockLanguageModelV1({
      doGenerate: async () => {
        callIndex++;
        if (callIndex === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'tool-calls',
            usage: { promptTokens: 30, completionTokens: 15 },
            toolCalls: [
              {
                toolCallType: 'function',
                toolCallId: 'tc_1',
                toolName: 'write_file',
                args: JSON.stringify({ path: 'index.html', content: '<h1>Hello</h1>' }),
              },
            ],
          };
        }
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 40, completionTokens: 20 },
          text: JSON.stringify({
            filesCreated: ['index.html'],
            filesModified: [],
            dependenciesAdded: [],
            buildResult: { success: true, exitCode: 0, summary: 'Built' },
            errorsEncountered: [],
            remainingWork: [],
          }),
        };
      },
    });

    const designer = new DesignerAgent();
    const simModels = createSimulationModelsForSpec(sampleBusinessSpec, 'Build index.html');
    const designSpecResult = await designer.execute(
      {
        generationId: 'gen_multi',
        projectId: 'proj_multi',
        taskDescription: 'Design',
        businessSpec: sampleBusinessSpec,
      },
      {
        model: simModels.designer,
        toolRegistry: createDefaultToolRegistry(),
        toolContext: { generationId: 'gen_multi', projectId: 'proj_multi' },
      }
    );

    const builder = new BuilderAgent();
    const result = await builder.execute(
      {
        generationId: 'gen_multi',
        projectId: 'proj_multi',
        taskDescription: 'Build index.html',
        businessSpec: sampleBusinessSpec,
        designSpec: designSpecResult.output,
      },
      {
        model: multiStepBuilderModel,
        toolRegistry,
        toolContext: { generationId: 'gen_multi', projectId: 'proj_multi' },
      }
    );

    expect(writtenFiles['index.html']).toBe('<h1>Hello</h1>');
    expect(result.metadata.stepsUsed).toBe(2);
    expect(result.metadata.modelCalls).toBe(2);
    expect(result.metadata.toolCallCount).toBe(1);
    expect(result.metadata.toolNames).toEqual(['write_file']);
    expect(result.metadata.stepTelemetry).toHaveLength(2);
    expect(result.metadata.usage).toEqual({
      promptTokens: 70,
      completionTokens: 35,
      totalTokens: 105,
    });
  });

  it('5 & 7. enforces tool permissions and never converts PermissionDeniedError into recoverable result', async () => {
    const registry = createDefaultToolRegistry();

    await expect(
      registry.execute(
        'write_file',
        { path: 'index.html', content: '<p>x</p>' },
        { agentRole: 'designer', generationId: 'gen_1', projectId: 'proj_1' }
      )
    ).rejects.toThrow(PermissionDeniedError);

    const sdkTools = registry.toAISDKTools({
      agentRole: 'designer',
      generationId: 'gen_1',
      projectId: 'proj_1',
    });
    expect(sdkTools.write_file).toBeUndefined();

    // Even if a tool's execute handler throws PermissionDeniedError internally,
    // toAISDKTools must re-throw it rather than returning a recoverable object.
    const customRegistry = new ToolRegistry();
    customRegistry.register({
      name: 'restricted_action',
      description: 'Restricted',
      allowedAgents: ['builder'],
      inputSchema: z.object({}),
      execute: async () => {
        throw new PermissionDeniedError('Not allowed');
      },
    });
    const builderTools = customRegistry.toAISDKTools({
      agentRole: 'builder',
      generationId: 'gen_1',
      projectId: 'proj_1',
    });
    await expect(
      builderTools.restricted_action!.execute!({}, { toolCallId: 'tc_perm', messages: [] })
    ).rejects.toThrow(PermissionDeniedError);
  });

  it('6. surfaces recoverable tool errors safely without exposing host paths or secrets', async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: 'read_safe',
      description: 'Read a workspace file',
      allowedAgents: ['builder'],
      inputSchema: z.object({ path: z.string() }),
      execute: async (input) => {
        if (input.path.includes('..')) {
          throw new PathTraversalError('/Users/secret-host/etc/passwd');
        }
        return { content: 'ok' };
      },
    });

    const sdkTools = registry.toAISDKTools({
      agentRole: 'builder',
      generationId: 'gen_1',
      projectId: 'proj_1',
    });

    const result = await sdkTools.read_safe!.execute!(
      { path: '../etc/passwd' },
      { toolCallId: 'tc_recover', messages: [] }
    );

    expect(result).toEqual({
      ok: false,
      recoverable: true,
      toolName: 'read_safe',
      errorCode: 'PATH_TRAVERSAL',
      message: 'Access denied: path must remain within the workspace.',
    });
    expect(JSON.stringify(result)).not.toContain('/Users/secret-host');
  });

  it('8. retries transient model-request failures within the configured limit', async () => {
    const schema = z.object({ status: z.string() });
    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0 },
      sleep: async () => {},
    });

    let attempts = 0;
    const flakyModel = new MockLanguageModelV1({
      provider: 'custom-live',
      modelId: 'test-model',
      doGenerate: async () => {
        attempts++;
        if (attempts < 3) {
          const err = new Error('Rate limit exceeded') as Error & { statusCode?: number };
          err.statusCode = 429;
          throw err;
        }
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 15, completionTokens: 5 },
          text: JSON.stringify({ status: 'ok' }),
        };
      },
    });

    const result = await service.executeStructured({
      agentName: 'RetryTestAgent',
      agentRole: 'orchestrator',
      system: 'JSON',
      prompt: 'Go',
      outputSchema: schema,
      model: flakyModel,
    });

    expect(attempts).toBe(3);
    expect(result.output).toEqual({ status: 'ok' });
    expect(result.telemetry.retryCount).toBe(2);
    expect(result.telemetry.provider).toBe('custom-live');
  });

  it('9. does not retry or duplicate tool side effects after a tool has been invoked', async () => {
    const toolRegistry = new ToolRegistry();
    let sideEffectCount = 0;
    toolRegistry.register({
      name: 'mutate_state',
      description: 'Side-effecting tool',
      allowedAgents: ['builder'],
      inputSchema: z.object({ value: z.string() }),
      execute: async (input) => {
        sideEffectCount++;
        return { saved: input.value };
      },
    });

    let modelCallCount = 0;
    const failAfterToolModel = new MockLanguageModelV1({
      provider: 'custom-live',
      modelId: 'test-model',
      doGenerate: async () => {
        modelCallCount++;
        if (modelCallCount === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'tool-calls',
            usage: { promptTokens: 10, completionTokens: 5 },
            toolCalls: [
              {
                toolCallType: 'function',
                toolCallId: 'tc_side',
                toolName: 'mutate_state',
                args: JSON.stringify({ value: 'once' }),
              },
            ],
          };
        }
        const err = new Error('Temporary 503 after tool') as Error & { statusCode?: number };
        err.statusCode = 503;
        throw err;
      },
    });

    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0 },
      sleep: async () => {},
    });

    const tools = toolRegistry.toAISDKTools({
      agentRole: 'builder',
      generationId: 'gen_1',
      projectId: 'proj_1',
    });

    await expect(
      service.executeStructured({
        agentName: 'BuilderAgent',
        agentRole: 'builder',
        system: 'Build',
        prompt: 'Mutate once',
        outputSchema: z.object({ done: z.boolean() }),
        model: failAfterToolModel,
        tools,
      })
    ).rejects.toThrow(ProviderError);

    expect(sideEffectCount).toBe(1);
    expect(modelCallCount).toBe(2);
  });

  it('10. handles caller abort and timeout errors without invalid retries', async () => {
    const telemetryEvents: ModelExecutionTelemetry[] = [];
    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0 },
      onTelemetry: (t) => telemetryEvents.push(t),
    });

    const controller = new AbortController();
    controller.abort(new Error('User cancelled'));

    let calls = 0;
    const model = new MockLanguageModelV1({
      doGenerate: async () => {
        calls++;
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 1, completionTokens: 1 },
          text: JSON.stringify({ ok: true }),
        };
      },
    });

    await expect(
      service.executeStructured({
        agentName: 'AbortedAgent',
        agentRole: 'qa',
        system: 'QA',
        prompt: 'Check',
        outputSchema: z.object({ ok: z.boolean() }),
        model,
        abortSignal: controller.signal,
      })
    ).rejects.toThrow(ProviderError);

    expect(calls).toBe(0);
    expect(telemetryEvents[0]?.outcome).toBe('failed');
    expect(telemetryEvents[0]?.errorCategory).toBe('aborted');
    expect(telemetryEvents[0]?.retryCount).toBe(0);

    // Timeout error classification
    const timeoutModel = new MockLanguageModelV1({
      doGenerate: async () => {
        const err = new Error('Request timed out');
        err.name = 'TimeoutError';
        throw err;
      },
    });

    await expect(
      service.executeStructured({
        agentName: 'TimeoutAgent',
        agentRole: 'qa',
        system: 'QA',
        prompt: 'Check',
        outputSchema: z.object({ ok: z.boolean() }),
        model: timeoutModel,
        retryPolicy: { maxRetries: 0 },
      })
    ).rejects.toThrow(ProviderError);

    expect(telemetryEvents[1]?.outcome).toBe('failed');
    expect(telemetryEvents[1]?.errorCategory).toBe('timeout');
  });

  it('11. supports provider-independent ModelProvider resolution without OpenRouter', async () => {
    const customProvider: ModelProvider = {
      name: 'custom-provider',
      getModel: () => createMockModelFromText({ ok: true }),
      getModelForAgent: (role) => ({
        model: new MockLanguageModelV1({
          provider: 'custom-provider',
          modelId: `${role}-custom-v1`,
          doGenerate: async () => ({
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'stop',
            usage: { promptTokens: 12, completionTokens: 8 },
            text: JSON.stringify({
              status: 'passed',
              summary: 'Verified via custom provider',
              issues: [],
            }),
          }),
        }),
        config: {
          role,
          modelId: `${role}-custom-v1`,
          temperature: 0.1,
          maxTokens: 1024,
          maxSteps: 1,
          timeoutMs: 5000,
        },
      }),
    };

    const qa = new QAAgent();
    const registry = createDefaultToolRegistry();
    const result = await qa.execute(
      {
        generationId: 'gen_custom',
        projectId: 'proj_custom',
        taskDescription: 'QA',
        requirementsSummary: 'Test',
      },
      {
        modelProvider: customProvider,
        toolRegistry: registry,
        toolContext: { generationId: 'gen_custom', projectId: 'proj_custom' },
      }
    );

    expect(result.metadata.provider).toBe('custom-provider');
    expect(result.metadata.modelId).toBe('qa-custom-v1');
    expect(result.metadata.executionMode).toBe('live');
    expect(result.metadata.usage).toEqual({
      promptTokens: 12,
      completionTokens: 8,
      totalTokens: 20,
    });
  });

  it('rejects invalid structured output with ValidationError without retrying', async () => {
    let calls = 0;
    const badModel = new MockLanguageModelV1({
      doGenerate: async () => {
        calls++;
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 5, completionTokens: 5 },
          text: JSON.stringify({ wrong: 'shape' }),
        };
      },
    });

    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0 },
    });

    await expect(
      service.executeStructured({
        agentName: 'InvalidOutputAgent',
        agentRole: 'orchestrator',
        system: 'JSON',
        prompt: 'Go',
        outputSchema: z.object({ expected: z.string() }),
        model: badModel,
      })
    ).rejects.toThrow(ValidationError);

    expect(calls).toBe(1);
  });

  it('Test A: stops immediately when overall execution deadline would be exceeded during backoff', async () => {
    const telemetryEvents: ModelExecutionTelemetry[] = [];
    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 250, maxDelayMs: 500 },
      onTelemetry: (t) => telemetryEvents.push(t),
    });

    let attempts = 0;
    const flakyModel = new MockLanguageModelV1({
      doGenerate: async () => {
        attempts++;
        const err = new Error('Rate limit') as Error & { statusCode?: number };
        err.statusCode = 429;
        throw err;
      },
    });

    await expect(
      service.executeStructured({
        agentName: 'DeadlineAgent',
        agentRole: 'orchestrator',
        system: 'JSON',
        prompt: 'Go',
        outputSchema: z.object({ ok: z.boolean() }),
        model: flakyModel,
        modelConfigOverrides: { timeoutMs: 40 },
      })
    ).rejects.toThrow(ProviderError);

    expect(attempts).toBe(1);
    expect(telemetryEvents).toHaveLength(1);
    expect(telemetryEvents[0]?.outcome).toBe('failed');
    expect(telemetryEvents[0]?.errorCategory).toBe('timeout');
    expect(telemetryEvents[0]?.modelCalls).toBe(1);
    expect(telemetryEvents[0]?.retryCount).toBe(0);
  });

  it('Test B: stops immediately when caller AbortSignal fires during backoff', async () => {
    const telemetryEvents: ModelExecutionTelemetry[] = [];
    const controller = new AbortController();
    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 500, maxDelayMs: 500 },
      sleep: async () => {
        controller.abort(new Error('Cancelled during backoff'));
        await new Promise((resolve) => setTimeout(resolve, 200));
      },
      onTelemetry: (t) => telemetryEvents.push(t),
    });

    let attempts = 0;
    const flakyModel = new MockLanguageModelV1({
      doGenerate: async () => {
        attempts++;
        const err = new Error('Rate limit') as Error & { statusCode?: number };
        err.statusCode = 429;
        throw err;
      },
    });

    await expect(
      service.executeStructured({
        agentName: 'AbortDuringBackoffAgent',
        agentRole: 'orchestrator',
        system: 'JSON',
        prompt: 'Go',
        outputSchema: z.object({ ok: z.boolean() }),
        model: flakyModel,
        abortSignal: controller.signal,
      })
    ).rejects.toThrow(ProviderError);

    expect(attempts).toBe(1);
    expect(telemetryEvents).toHaveLength(1);
    expect(telemetryEvents[0]?.outcome).toBe('failed');
    expect(telemetryEvents[0]?.errorCategory).toBe('aborted');
    expect(telemetryEvents[0]?.modelCalls).toBe(1);
  });

  it('Test C: counts failed and successful model requests accurately after retry success', async () => {
    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0 },
      sleep: async () => {},
    });

    let attempts = 0;
    const flakyModel = new MockLanguageModelV1({
      doGenerate: async () => {
        attempts++;
        if (attempts === 1) {
          const err = new Error('Rate limit') as Error & { statusCode?: number };
          err.statusCode = 429;
          throw err;
        }
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 10, completionTokens: 5 },
          text: JSON.stringify({ status: 'recovered' }),
        };
      },
    });

    const result = await service.executeStructured({
      agentName: 'AccountingRetryAgent',
      agentRole: 'orchestrator',
      system: 'JSON',
      prompt: 'Go',
      outputSchema: z.object({ status: z.string() }),
      model: flakyModel,
    });

    expect(result.output).toEqual({ status: 'recovered' });
    expect(result.telemetry.modelCalls).toBe(2);
    expect(result.telemetry.retryCount).toBe(1);
    expect(result.telemetry.stepsUsed).toBe(1);
  });

  it('Test D: counts all model requests in a failed multi-step attempt without counting tool executions', async () => {
    const telemetryEvents: ModelExecutionTelemetry[] = [];
    const toolRegistry = new ToolRegistry();
    let toolRuns = 0;
    toolRegistry.register({
      name: 'step_tool',
      description: 'Execute a step tool',
      allowedAgents: ['builder'],
      inputSchema: z.object({ value: z.string() }),
      execute: async (input) => {
        toolRuns++;
        return { ok: true, value: input.value };
      },
    });

    let stepCalls = 0;
    const multiStepFailModel = new MockLanguageModelV1({
      doGenerate: async () => {
        stepCalls++;
        if (stepCalls === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'tool-calls',
            usage: { promptTokens: 15, completionTokens: 10 },
            toolCalls: [
              {
                toolCallType: 'function',
                toolCallId: 'tc_step1',
                toolName: 'step_tool',
                args: JSON.stringify({ value: 'one' }),
              },
            ],
          };
        }
        const err = new Error('Server error on step 2') as Error & { statusCode?: number };
        err.statusCode = 503;
        throw err;
      },
    });

    const service = new ModelExecutionService({
      retryPolicy: { maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0 },
      onTelemetry: (t) => telemetryEvents.push(t),
    });

    const tools = toolRegistry.toAISDKTools({
      agentRole: 'builder',
      generationId: 'gen_multistep_fail',
      projectId: 'proj_multistep_fail',
    });

    await expect(
      service.executeStructured({
        agentName: 'BuilderAgent',
        agentRole: 'builder',
        system: 'Build',
        prompt: 'Run step tool then fail',
        outputSchema: z.object({ done: z.boolean() }),
        model: multiStepFailModel,
        tools,
      })
    ).rejects.toThrow(ProviderError);

    expect(toolRuns).toBe(1);
    expect(stepCalls).toBe(2);
    expect(telemetryEvents).toHaveLength(1);
    expect(telemetryEvents[0]?.outcome).toBe('failed');
    expect(telemetryEvents[0]?.modelCalls).toBe(2);
    expect(telemetryEvents[0]?.retryCount).toBe(0);
    expect(telemetryEvents[0]?.errorCategory).toBe('server_error');
  });
});
