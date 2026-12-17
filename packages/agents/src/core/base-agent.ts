import { randomUUID } from 'node:crypto';
import type { CoreTool, LanguageModelV1 } from 'ai';
import { z } from 'zod';
import {
  AgentRole,
  ConsoleLogger,
  ExecutionMode,
  Logger,
  sanitizeValue,
  ValidationError,
} from '@aakaar/shared';
import {
  AgentModelConfig,
  GenerationBudgetTracker,
  ModelExecutionService,
  type ModelErrorCategory,
  type ModelProvider,
  type StepTelemetry,
  type TokenUsage,
} from '@aakaar/ai';
import { ToolExecutionContext, ToolRegistry } from '@aakaar/tools';

export interface AgentExecutionMetadata {
  agentRunId: string;
  agentId: string;
  agentRole: AgentRole;
  provider: string;
  modelId: string;
  modelCalls: number;
  executionMode: ExecutionMode;
  durationMs: number;
  stepsUsed: number;
  finishReason: string;
  decisionSummary: string;
  inputSummary: Record<string, unknown>;
  usage?: TokenUsage;
  startedAt: string;
  completedAt: string;
  retryCount?: number;
  stepTelemetry?: StepTelemetry[];
  toolCallCount?: number;
  toolNames?: string[];
  estimatedCostUsd?: number;
  actualCostUsd?: number;
  remainingRequestsBudget?: number;
  remainingUsdBudget?: number;
  errorCategory?: ModelErrorCategory;
}

export interface AgentRunResult<TOutput> {
  output: TOutput;
  metadata: AgentExecutionMetadata;
  rawText: string;
}

export interface AgentExecutionDependencies {
  model?: LanguageModelV1;
  modelProvider?: ModelProvider;
  modelExecutionService?: ModelExecutionService;
  toolRegistry: ToolRegistry;
  toolContext: Omit<ToolExecutionContext, 'agentRole'>;
  modelConfigOverrides?: Partial<AgentModelConfig>;
  budgetTracker?: GenerationBudgetTracker;
  abortSignal?: AbortSignal;
  logger?: Logger;
}

export interface BaseAgentDefinition<
  TInput extends z.ZodTypeAny,
  TOutput extends z.ZodTypeAny,
> {
  id: string;
  role: AgentRole;
  name: string;
  description: string;
  systemInstructions: string;
  inputSchema: TInput;
  outputSchema: TOutput;
  permittedTools: readonly string[];
  defaultModelConfig?: Partial<AgentModelConfig>;
}

export abstract class BaseAgent<
  TInput extends z.ZodTypeAny,
  TOutput extends z.ZodTypeAny,
> {
  public readonly id: string;
  public readonly role: AgentRole;
  public readonly name: string;
  public readonly description: string;
  public readonly systemInstructions: string;
  public readonly inputSchema: TInput;
  public readonly outputSchema: TOutput;
  public readonly permittedTools: readonly string[];
  protected readonly defaultModelConfig?: Partial<AgentModelConfig>;

  constructor(def: BaseAgentDefinition<TInput, TOutput>) {
    this.id = def.id;
    this.role = def.role;
    this.name = def.name;
    this.description = def.description;
    this.systemInstructions = def.systemInstructions;
    this.inputSchema = def.inputSchema;
    this.outputSchema = def.outputSchema;
    this.permittedTools = def.permittedTools;
    this.defaultModelConfig = def.defaultModelConfig;
  }

  protected abstract buildUserPrompt(input: z.infer<TInput>): string;

  protected resolveModel(deps: AgentExecutionDependencies): {
    model: LanguageModelV1;
    config: AgentModelConfig;
  } {
    const executionService = deps.modelExecutionService ?? new ModelExecutionService({ logger: deps.logger });
    const resolved = executionService.resolveModel(this.role, {
      model: deps.model,
      modelProvider: deps.modelProvider,
      modelConfigOverrides: {
        ...this.defaultModelConfig,
        ...deps.modelConfigOverrides,
      },
    });
    return { model: resolved.model, config: resolved.config };
  }

  protected buildPermittedTools(
    deps: AgentExecutionDependencies,
    agentRunId: string
  ): Record<string, CoreTool> {
    const fullCtx: ToolExecutionContext = {
      ...deps.toolContext,
      agentRole: this.role,
      agentRunId,
    };
    const allAgentTools = deps.toolRegistry.toAISDKTools(fullCtx);
    const filtered: Record<string, CoreTool> = {};
    for (const toolName of this.permittedTools) {
      if (allAgentTools[toolName]) {
        filtered[toolName] = allAgentTools[toolName];
      }
    }
    return filtered;
  }

  protected summarizeDecision(output: unknown, mode: ExecutionMode): string {
    const prefix = mode === 'simulation' ? '[Simulated deterministic response] ' : '';
    if (output && typeof output === 'object') {
      const obj = output as Record<string, unknown>;
      if (typeof obj.decision === 'string') {
        const target = typeof obj.agent === 'string' ? ` -> ${obj.agent}` : '';
        const reason = typeof obj.reason === 'string' ? `: ${obj.reason}` : '';
        return `${prefix}Decision "${obj.decision}"${target}${reason}`;
      }
      if (typeof obj.designDirection === 'string') {
        return `${prefix}DesignSpecification: ${obj.designDirection}`;
      }
      if (obj.buildResult && typeof obj.buildResult === 'object') {
        const br = obj.buildResult as Record<string, unknown>;
        return `${prefix}Build ${br.success ? 'succeeded' : 'failed'}: ${String(br.summary ?? '')}`;
      }
      if (typeof obj.status === 'string' && typeof obj.summary === 'string') {
        return `${prefix}QA ${obj.status}: ${obj.summary}`;
      }
    }
    return `${prefix}${this.name} completed structured output.`;
  }

  async execute(
    rawInput: z.input<TInput>,
    deps: AgentExecutionDependencies
  ): Promise<AgentRunResult<z.infer<TOutput>>> {
    const logger = deps.logger ?? new ConsoleLogger(`Agent:${this.role}`);
    const parsedInput = this.inputSchema.safeParse(rawInput);
    if (!parsedInput.success) {
      throw new ValidationError(`Invalid input for agent "${this.name}"`, {
        issues: parsedInput.error.issues,
      });
    }

    const agentRunId = `run_${randomUUID().slice(0, 8)}`;
    const executionService =
      deps.modelExecutionService ?? new ModelExecutionService({ logger });
    const mergedOverrides: Partial<AgentModelConfig> = {
      ...this.defaultModelConfig,
      ...deps.modelConfigOverrides,
    };
    const tools = this.buildPermittedTools(deps, agentRunId);
    const prompt = this.buildUserPrompt(parsedInput.data);
    const inputSummary = sanitizeValue(parsedInput.data) as Record<string, unknown>;

    const resolved = executionService.resolveModel(this.role, {
      model: deps.model,
      modelProvider: deps.modelProvider,
      modelConfigOverrides: mergedOverrides,
    });

    logger.info('Starting agent execution', {
      agentRunId,
      agentId: this.id,
      role: this.role,
      modelId: resolved.config.modelId,
      executionMode:
        resolved.providerName === 'mock' ? 'simulation' : 'live',
      permittedToolCount: Object.keys(tools).length,
      maxSteps: resolved.config.maxSteps,
    });

    try {
      const result = await executionService.executeStructured<z.infer<TOutput>>({
        executionId: agentRunId,
        agentName: this.name,
        agentRole: this.role,
        system: this.systemInstructions,
        prompt,
        outputSchema: this.outputSchema,
        model: deps.model,
        modelProvider: deps.modelProvider,
        modelConfigOverrides: mergedOverrides,
        tools,
        budgetTracker: deps.budgetTracker,
        abortSignal: deps.abortSignal,
        logger,
      });

      const decisionSummary = this.summarizeDecision(
        result.output,
        result.telemetry.executionMode
      );

      const metadata: AgentExecutionMetadata = {
        agentRunId,
        agentId: this.id,
        agentRole: this.role,
        provider: result.telemetry.provider,
        modelId: result.telemetry.modelId,
        modelCalls: result.telemetry.modelCalls,
        executionMode: result.telemetry.executionMode,
        durationMs: result.telemetry.durationMs,
        stepsUsed: result.telemetry.stepsUsed,
        finishReason: result.telemetry.finishReason,
        decisionSummary,
        inputSummary,
        usage: result.telemetry.usage,
        startedAt: result.telemetry.startedAt,
        completedAt: result.telemetry.completedAt,
        retryCount: result.telemetry.retryCount,
        stepTelemetry: result.telemetry.stepTelemetry,
        toolCallCount: result.telemetry.toolCallCount,
        toolNames: result.telemetry.toolNames,
        estimatedCostUsd: result.telemetry.estimatedCostUsd,
        actualCostUsd: result.telemetry.actualCostUsd,
        remainingRequestsBudget: result.telemetry.remainingRequestsBudget,
        remainingUsdBudget: result.telemetry.remainingUsdBudget,
      };

      logger.info('Completed agent execution', {
        agentRunId,
        agentId: this.id,
        role: this.role,
        executionMode: metadata.executionMode,
        durationMs: metadata.durationMs,
        stepsUsed: metadata.stepsUsed,
        usage: metadata.usage,
        retryCount: metadata.retryCount,
      });

      return {
        output: result.output,
        metadata,
        rawText: result.rawText,
      };
    } catch (error) {
      logger.error('Agent execution failed', {
        agentId: this.id,
        role: this.role,
        error: error instanceof Error ? error.message : String(error),
        details: (error as { details?: unknown })?.details,
      });
      throw error;
    }
  }
}
