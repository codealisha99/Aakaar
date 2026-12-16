import { randomUUID } from 'node:crypto';
import { generateText, NoObjectGeneratedError, Output, type CoreTool, type LanguageModelV1 } from 'ai';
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
  extractTokenUsage,
  getModelConfigForRole,
  normalizeProviderError,
  type OpenRouterClient,
  type TokenUsage,
} from '@aakaar/ai';
import { ToolExecutionContext, ToolRegistry } from '@aakaar/tools';

export interface AgentExecutionMetadata {
  agentRunId: string;
  agentId: string;
  agentRole: AgentRole;
  modelId: string;
  executionMode: ExecutionMode;
  durationMs: number;
  stepsUsed: number;
  finishReason: string;
  decisionSummary: string;
  inputSummary: Record<string, unknown>;
  usage?: TokenUsage;
  startedAt: string;
  completedAt: string;
}

export interface AgentRunResult<TOutput> {
  output: TOutput;
  metadata: AgentExecutionMetadata;
  rawText: string;
}

export interface AgentExecutionDependencies {
  model?: LanguageModelV1;
  openRouterClient?: OpenRouterClient;
  toolRegistry: ToolRegistry;
  toolContext: Omit<ToolExecutionContext, 'agentRole'>;
  modelConfigOverrides?: Partial<AgentModelConfig>;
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
    const config = getModelConfigForRole(this.role, {
      ...this.defaultModelConfig,
      ...deps.modelConfigOverrides,
    });

    if (deps.model) {
      return { model: deps.model, config };
    }
    if (deps.openRouterClient) {
      return deps.openRouterClient.getModelForAgent(this.role, {
        ...this.defaultModelConfig,
        ...deps.modelConfigOverrides,
      });
    }
    throw new ValidationError(
      `Agent "${this.name}" requires either a LanguageModelV1 or OpenRouterClient.`
    );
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

  protected detectExecutionMode(model: LanguageModelV1): ExecutionMode {
    if (
      model.provider === 'mock' ||
      model.modelId === 'mock-model-id' ||
      model.provider.toLowerCase().includes('mock')
    ) {
      return 'simulation';
    }
    return 'live';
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
    const { model, config } = this.resolveModel(deps);
    const executionMode = this.detectExecutionMode(model);
    const tools = this.buildPermittedTools(deps, agentRunId);
    const prompt = this.buildUserPrompt(parsedInput.data);
    const inputSummary = sanitizeValue(parsedInput.data) as Record<string, unknown>;

    const startedAt = new Date().toISOString();
    const startTime = Date.now();

    logger.info('Starting agent execution', {
      agentRunId,
      agentId: this.id,
      role: this.role,
      modelId: config.modelId,
      executionMode,
      permittedToolCount: Object.keys(tools).length,
      maxSteps: config.maxSteps,
    });

    try {
      const result = await generateText({
        model,
        system: this.systemInstructions,
        prompt,
        tools,
        maxSteps: config.maxSteps,
        maxTokens: config.maxTokens,
        temperature: config.temperature,
        experimental_output: Output.object({
          schema: this.outputSchema,
        }),
        abortSignal: AbortSignal.timeout(config.timeoutMs),
      });

      const structuredCandidate =
        result.experimental_output !== undefined
          ? result.experimental_output
          : parseJsonFromText(result.text);

      const validatedOutput = this.outputSchema.safeParse(structuredCandidate);
      if (!validatedOutput.success) {
        throw new ValidationError(
          `Agent "${this.name}" produced invalid structured output`,
          {
            issues: validatedOutput.error.issues,
            rawTextPreview: result.text.slice(0, 400),
          }
        );
      }

      const completedAt = new Date().toISOString();
      const durationMs = Date.now() - startTime;
      const usage = extractTokenUsage(result.usage);
      const decisionSummary = this.summarizeDecision(validatedOutput.data, executionMode);

      const metadata: AgentExecutionMetadata = {
        agentRunId,
        agentId: this.id,
        agentRole: this.role,
        modelId: executionMode === 'simulation' ? `simulation(${config.modelId})` : config.modelId,
        executionMode,
        durationMs,
        stepsUsed: result.steps.length,
        finishReason: result.finishReason,
        decisionSummary,
        inputSummary,
        usage,
        startedAt,
        completedAt,
      };

      logger.info('Completed agent execution', {
        agentRunId,
        agentId: this.id,
        role: this.role,
        executionMode,
        durationMs,
        stepsUsed: metadata.stepsUsed,
        usage,
      });

      return {
        output: validatedOutput.data,
        metadata,
        rawText: result.text,
      };
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error;
      }
      if (NoObjectGeneratedError.isInstance(error)) {
        throw new ValidationError(
          `Agent "${this.name}" failed structured output validation: ${error.message}`,
          { rawTextPreview: error.text?.slice(0, 400) }
        );
      }
      const normalized = normalizeProviderError(error, {
        modelId: config.modelId,
        agentRole: this.role,
      });
      logger.error('Agent execution failed', {
        agentId: this.id,
        role: this.role,
        error: normalized.message,
      });
      throw normalized;
    }
  }
}

function parseJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    return trimmed;
  }
}
