import { randomUUID } from 'node:crypto';
import {
  generateText,
  NoObjectGeneratedError,
  Output,
  zodSchema,
  type CoreTool,
  type LanguageModelV1,
} from 'ai';
import {
  AakaarError,
  AgentRole,
  BudgetExceededError,
  ConfigurationError,
  ConsoleLogger,
  DEFAULT_LIMITS,
  ExecutionMode,
  Logger,
  PermissionDeniedError,
  ProviderError,
  ValidationError,
} from '@aakaar/shared';
import { AgentModelConfig, getModelConfigForRole } from './model-config.js';
import {
  type DispatchReservation,
  estimateModelCostUsd,
  type GenerationBudgetSnapshot,
  type GenerationBudgetTracker,
} from './cost-governance.js';
import {
  extractActualCostUsd,
  extractTokenUsage,
  type TokenUsage,
} from './openrouter.js';

export interface ModelProvider {
  readonly name: string;
  getModel(modelId: string): LanguageModelV1;
  getModelForAgent(
    role: AgentRole,
    overrides?: Partial<AgentModelConfig>
  ): {
    model: LanguageModelV1;
    config: AgentModelConfig;
  };
}

export type ModelErrorCategory =
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'server_error'
  | 'authentication'
  | 'invalid_request'
  | 'invalid_output'
  | 'permission_denied'
  | 'tool_error'
  | 'budget_exceeded'
  | 'aborted'
  | 'unknown';

export interface RetryPolicy {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxRetries: DEFAULT_LIMITS.MAX_AUTOMATIC_RETRIES,
  baseDelayMs: 250,
  maxDelayMs: 2000,
};

export interface StepTelemetry {
  stepNumber: number;
  finishReason: string;
  usage?: TokenUsage;
  toolCallCount: number;
  toolNames: string[];
}

export interface ModelExecutionTelemetry {
  executionId: string;
  agentName: string;
  agentRole: AgentRole;
  provider: string;
  modelId: string;
  executionMode: ExecutionMode;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  stepsUsed: number;
  modelCalls: number;
  finishReason: string;
  usage?: TokenUsage;
  stepTelemetry: StepTelemetry[];
  toolCallCount: number;
  toolNames: string[];
  retryCount: number;
  estimatedCostUsd?: number;
  actualCostUsd?: number;
  costEstimationStatus?: 'estimated' | 'unknown_model_pricing' | 'missing_usage' | 'simulation';
  remainingRequestsBudget?: number;
  remainingUsdBudget?: number;
  budgetSnapshot?: GenerationBudgetSnapshot;
  outcome: 'succeeded' | 'failed';
  errorCategory?: ModelErrorCategory;
}

export type StructuredOutputSchema<TOutput> = Parameters<typeof Output.object<TOutput>>[0]['schema'] & {
  safeParse?: (input: unknown) => { success: true; data: TOutput } | { success: false; error: { issues: unknown[] } };
};

export interface ExecuteStructuredRequest<TOutput> {
  executionId?: string;
  agentName: string;
  agentRole: AgentRole;
  system: string;
  prompt: string;
  outputSchema: StructuredOutputSchema<TOutput>;
  model?: LanguageModelV1;
  modelProvider?: ModelProvider;
  modelConfigOverrides?: Partial<AgentModelConfig>;
  tools?: Record<string, CoreTool>;
  abortSignal?: AbortSignal;
  retryPolicy?: Partial<RetryPolicy>;
  budgetTracker?: GenerationBudgetTracker;
  logger?: Logger;
}

export interface ExecuteStructuredResult<TOutput> {
  output: TOutput;
  rawText: string;
  telemetry: ModelExecutionTelemetry;
}

export interface ClassifiedModelError {
  category: ModelErrorCategory;
  retryable: boolean;
  statusCode?: number;
  normalizedError: Error;
}

export interface ModelExecutionServiceOptions {
  defaultProvider?: ModelProvider;
  retryPolicy?: Partial<RetryPolicy>;
  logger?: Logger;
  sleep?: (ms: number) => Promise<void>;
  onTelemetry?: (telemetry: ModelExecutionTelemetry) => void;
}

const TRANSIENT_NETWORK_PATTERNS = [
  'econnreset',
  'econnrefused',
  'etimedout',
  'enotfound',
  'socket hang up',
  'network',
  'fetch failed',
  'temporarily unavailable',
];

export function detectExecutionMode(model: LanguageModelV1): ExecutionMode {
  if (
    model.provider === 'mock' ||
    model.modelId === 'mock-model-id' ||
    model.provider.toLowerCase().includes('mock')
  ) {
    return 'simulation';
  }
  return 'live';
}

export function classifyModelError(
  error: unknown,
  context?: {
    modelId?: string;
    agentRole?: AgentRole;
    provider?: string;
    callerAborted?: boolean;
  }
): ClassifiedModelError {
  if (error instanceof ValidationError) {
    return { category: 'invalid_output', retryable: false, normalizedError: error };
  }
  if (error instanceof PermissionDeniedError) {
    return { category: 'permission_denied', retryable: false, normalizedError: error };
  }
  if (error instanceof BudgetExceededError) {
    return { category: 'budget_exceeded', retryable: false, normalizedError: error };
  }
  if (error instanceof ConfigurationError) {
    return { category: 'invalid_request', retryable: false, normalizedError: error };
  }
  if (NoObjectGeneratedError.isInstance(error)) {
    const validationErr = new ValidationError(
      `Structured output validation failed: ${error.message}`,
      { rawTextPreview: error.text?.slice(0, 400) }
    );
    return { category: 'invalid_output', retryable: false, normalizedError: validationErr };
  }
  if (error instanceof AakaarError && !(error instanceof ProviderError)) {
    return { category: 'tool_error', retryable: false, normalizedError: error };
  }

  const errObj = error as { statusCode?: number; message?: string; name?: string } | undefined;
  const statusCode = errObj?.statusCode;
  const rawMessage = errObj?.message ?? String(error);
  const lowerMsg = rawMessage.toLowerCase();

  if (context?.callerAborted) {
    const abortedErr = new ProviderError(
      `Model request aborted: ${rawMessage}`,
      { category: 'aborted', statusCode, ...context },
      error
    );
    return { category: 'aborted', retryable: false, statusCode, normalizedError: abortedErr };
  }

  if (
    errObj?.name === 'TimeoutError' ||
    errObj?.name === 'AbortError' ||
    lowerMsg.includes('timeout') ||
    lowerMsg.includes('timed out')
  ) {
    const timeoutErr = new ProviderError(
      `Model request timed out: ${rawMessage}`,
      { category: 'timeout', timeout: true, statusCode, ...context },
      error
    );
    return { category: 'timeout', retryable: true, statusCode, normalizedError: timeoutErr };
  }

  if (statusCode === 429) {
    const rateLimitErr = new ProviderError(
      `Model provider rate limit exceeded (429): ${rawMessage}`,
      { category: 'rate_limit', statusCode, ...context },
      error
    );
    return { category: 'rate_limit', retryable: true, statusCode, normalizedError: rateLimitErr };
  }

  if (statusCode === 401 || statusCode === 403) {
    const authErr = new ProviderError(
      `Model provider authentication failed (${statusCode}). Verify provider credentials.`,
      { category: 'authentication', statusCode, ...context },
      error
    );
    return { category: 'authentication', retryable: false, statusCode, normalizedError: authErr };
  }

  if (statusCode !== undefined && statusCode >= 500) {
    const serverErr = new ProviderError(
      `Model provider server error (${statusCode}): ${rawMessage}`,
      { category: 'server_error', statusCode, ...context },
      error
    );
    return { category: 'server_error', retryable: true, statusCode, normalizedError: serverErr };
  }

  if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
    const clientErr = new ProviderError(
      `Model provider rejected request (${statusCode}): ${rawMessage}`,
      { category: 'invalid_request', statusCode, ...context },
      error
    );
    return { category: 'invalid_request', retryable: false, statusCode, normalizedError: clientErr };
  }

  if (TRANSIENT_NETWORK_PATTERNS.some((p) => lowerMsg.includes(p))) {
    const netErr = new ProviderError(
      `Transient model network error: ${rawMessage}`,
      { category: 'network', statusCode, ...context },
      error
    );
    return { category: 'network', retryable: true, statusCode, normalizedError: netErr };
  }

  if (error instanceof ProviderError) {
    return { category: 'unknown', retryable: false, statusCode, normalizedError: error };
  }

  const unknownErr = new ProviderError(
    `Model execution error: ${rawMessage}`,
    { category: 'unknown', statusCode, ...context },
    error
  );
  return { category: 'unknown', retryable: false, statusCode, normalizedError: unknownErr };
}

export class ModelExecutionService {
  private readonly defaultProvider?: ModelProvider;
  private readonly defaultRetryPolicy: RetryPolicy;
  private readonly logger: Logger;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly onTelemetry?: (telemetry: ModelExecutionTelemetry) => void;

  constructor(options: ModelExecutionServiceOptions = {}) {
    this.defaultProvider = options.defaultProvider;
    this.defaultRetryPolicy = {
      ...DEFAULT_RETRY_POLICY,
      ...options.retryPolicy,
    };
    this.logger = options.logger ?? new ConsoleLogger('ModelExecutionService');
    this.sleepFn =
      options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.onTelemetry = options.onTelemetry;
  }

  resolveModel(
    role: AgentRole,
    options: {
      model?: LanguageModelV1;
      modelProvider?: ModelProvider;
      modelConfigOverrides?: Partial<AgentModelConfig>;
    }
  ): {
    model: LanguageModelV1;
    config: AgentModelConfig;
    providerName: string;
  } {
    const config = getModelConfigForRole(role, options.modelConfigOverrides);

    if (options.model) {
      const mode = detectExecutionMode(options.model);
      const providerName =
        mode === 'simulation'
          ? 'mock'
          : options.model.provider || options.modelProvider?.name || 'custom';
      return { model: options.model, config, providerName };
    }

    const provider = options.modelProvider ?? this.defaultProvider;
    if (provider) {
      const resolved = provider.getModelForAgent(role, options.modelConfigOverrides);
      return {
        model: resolved.model,
        config: resolved.config,
        providerName: provider.name,
      };
    }

    throw new ValidationError(
      `Agent role "${role}" requires either a LanguageModelV1 or a ModelProvider.`
    );
  }

  async executeStructured<TOutput>(
    request: ExecuteStructuredRequest<TOutput>
  ): Promise<ExecuteStructuredResult<TOutput>> {
    const logger = request.logger ?? this.logger;
    const executionId = request.executionId ?? `exec_${randomUUID().slice(0, 8)}`;
    const { model, config, providerName } = this.resolveModel(request.agentRole, {
      model: request.model,
      modelProvider: request.modelProvider,
      modelConfigOverrides: request.modelConfigOverrides,
    });
    const executionMode = detectExecutionMode(model);
    const effectiveProvider = executionMode === 'simulation' ? 'mock' : providerName;
    const effectiveModelId =
      executionMode === 'simulation' ? `simulation(${config.modelId})` : config.modelId;

    const retryPolicy: RetryPolicy = {
      ...this.defaultRetryPolicy,
      ...request.retryPolicy,
    };

    const startedAt = new Date().toISOString();
    const startTime = Date.now();
    const deadlineMs = startTime + config.timeoutMs;
    const deadlineController = new AbortController();
    const deadlineTimer = setTimeout(() => {
      deadlineController.abort(new DOMException('Model execution timed out', 'TimeoutError'));
    }, Math.max(0, config.timeoutMs));

    const combinedSignal = request.abortSignal
      ? AbortSignal.any([request.abortSignal, deadlineController.signal])
      : deadlineController.signal;

    let retryCount = 0;
    let totalModelCalls = 0;
    let totalToolExecutions = 0;
    const budgetTracker = request.budgetTracker;
    const estimatedInputTokens = estimateConservativeInputTokens(
      request.system,
      request.prompt,
      request.tools
    );

    const buildFailureTelemetry = (
      category: ModelErrorCategory,
      snapshot?: GenerationBudgetSnapshot
    ): ModelExecutionTelemetry => ({
      executionId,
      agentName: request.agentName,
      agentRole: request.agentRole,
      provider: effectiveProvider,
      modelId: effectiveModelId,
      executionMode,
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startTime,
      stepsUsed: 0,
      modelCalls: totalModelCalls,
      finishReason: 'error',
      stepTelemetry: [],
      toolCallCount: totalToolExecutions,
      toolNames: [],
      retryCount,
      ...(snapshot
        ? {
            remainingRequestsBudget: snapshot.remainingGenerationRequests,
            remainingUsdBudget: snapshot.remainingGenerationUsd,
            budgetSnapshot: snapshot,
          }
        : {}),
      outcome: 'failed',
      errorCategory: category,
    });

    try {
      for (let attempt = 0; attempt <= retryPolicy.maxRetries; attempt++) {
        let hasExecutedTool = false;
        let stepsCompletedInAttempt = 0;
        let attemptStarted = false;
        let primaryReservation: DispatchReservation | undefined;
        const extraStepReservations: DispatchReservation[] = [];
        const attemptController = new AbortController();
        const attemptSignal = AbortSignal.any([combinedSignal, attemptController.signal]);
        let budgetAbortError: Error | undefined;

        const wrappedTools = wrapToolsWithSideEffectGuard(request.tools, () => {
          hasExecutedTool = true;
          totalToolExecutions += 1;
        });

        try {
          if (request.abortSignal?.aborted) {
            throw request.abortSignal.reason ?? new DOMException('Aborted', 'AbortError');
          }
          if (deadlineController.signal.aborted || Date.now() >= deadlineMs) {
            throw (
              deadlineController.signal.reason ??
              new DOMException('Model execution timed out', 'TimeoutError')
            );
          }

          if (budgetTracker) {
            primaryReservation = await budgetTracker.reserveDispatch({
              role: request.agentRole,
              executionMode,
              modelId: effectiveModelId,
              estimatedInputTokens,
              maxOutputTokens: config.maxTokens,
            });
          }

          const effectiveMaxSteps = budgetTracker
            ? Math.max(
                1,
                Math.min(config.maxSteps, 1 + budgetTracker.getRemainingRequests(request.agentRole))
              )
            : config.maxSteps;

          attemptStarted = true;
          // JSON mode (response_format) makes many models answer immediately and skip tools.
          // For multi-step tool agents, describe the schema in the prompt and parse the final text instead.
          const toolLoop = Object.keys(wrappedTools ?? {}).length > 0 && effectiveMaxSteps >= 3;
          // Leave one request for the finalize call below.
          const loopSteps = toolLoop ? effectiveMaxSteps - 1 : effectiveMaxSteps;
          const result = await generateText({
            model,
            system: toolLoop ? withJsonSchemaInstruction(request.system, request.outputSchema) : request.system,
            prompt: request.prompt,
            // A single-step run cannot use tool results; offering tools only invites an answerless tool call.
            tools: loopSteps > 1 ? wrappedTools : undefined,
            maxSteps: loopSteps,
            maxTokens: config.maxTokens,
            temperature: config.temperature,
            maxRetries: 0,
            experimental_output: toolLoop
              ? undefined
              : Output.object({
                  schema: request.outputSchema,
                }),
            abortSignal: attemptSignal,
            onStepFinish: async (stepResult) => {
              stepsCompletedInAttempt++;
              if (
                budgetTracker &&
                stepResult.finishReason === 'tool-calls' &&
                stepsCompletedInAttempt < loopSteps
              ) {
                try {
                  const nextRes = await budgetTracker.reserveDispatch({
                    role: request.agentRole,
                    executionMode,
                    modelId: effectiveModelId,
                    estimatedInputTokens,
                    maxOutputTokens: config.maxTokens,
                  });
                  extraStepReservations.push(nextRes);
                } catch (err) {
                  budgetAbortError = err instanceof Error ? err : new Error(String(err));
                  attemptController.abort(budgetAbortError);
                }
              }
            },
          });

          if (budgetAbortError) {
            throw budgetAbortError;
          }

          // The SDK getter throws when text isn't bare JSON (e.g. ```json fences); fall back to our tolerant parser.
          let structuredCandidate: unknown;
          try {
            structuredCandidate = result.experimental_output ?? parseJsonFromText(result.text);
          } catch {
            structuredCandidate = parseJsonFromText(result.text);
          }

          // A tool loop can end on a tool call (step limit) or with prose. Ask again with tools off and
          // JSON mode on; if that reply is invalid too, retry once with the validation errors as feedback.
          let finalText = result.text;
          let finalizeUsage: ReturnType<typeof extractTokenUsage>;
          const MAX_FINALIZE_ATTEMPTS = 2;
          for (
            let attempt = 0;
            toolLoop &&
            attempt < MAX_FINALIZE_ATTEMPTS &&
            typeof request.outputSchema.safeParse === 'function';
            attempt++
          ) {
            const check = request.outputSchema.safeParse(structuredCandidate);
            if (check.success) break;
            if (budgetTracker) {
              extraStepReservations.push(
                await budgetTracker.reserveDispatch({
                  role: request.agentRole,
                  executionMode,
                  modelId: effectiveModelId,
                  estimatedInputTokens,
                  maxOutputTokens: config.maxTokens,
                })
              );
            }
            const feedback =
              attempt === 0
                ? 'Tool use is finished and no more tools can be called. Reply now with ONLY the final JSON object (matching the schema) describing what was done.'
                : `That reply was not the final answer object. Validation errors: ${(check.error.issues as Array<{ path?: Array<string | number>; message?: string }>)
                    .slice(0, 8)
                    .map((i) => `${i.path?.join('.') || '(root)'}: ${i.message ?? 'invalid'}`)
                    .join('; ')}. Do not request tools. Reply with ONLY the complete final JSON object matching the schema.`;
            const finalize = await generateText({
              model,
              system: withJsonSchemaInstruction(request.system, request.outputSchema),
              messages: [
                { role: 'user', content: request.prompt },
                ...withoutTrailingTextAnswer(result.response.messages),
                { role: 'user', content: feedback },
              ],
              maxTokens: config.maxTokens,
              temperature: config.temperature,
              maxRetries: 0,
              experimental_output: Output.object({ schema: request.outputSchema }),
              abortSignal: attemptSignal,
            });
            totalModelCalls += 1;
            finalText = finalize.text;
            finalizeUsage = sumUsage(finalizeUsage, extractTokenUsage(finalize.usage));
            try {
              structuredCandidate = finalize.experimental_output ?? parseJsonFromText(finalize.text);
            } catch {
              structuredCandidate = parseJsonFromText(finalize.text);
            }
          }

          let validatedOutput: TOutput;
          if (typeof request.outputSchema.safeParse === 'function') {
            const parsed = request.outputSchema.safeParse(structuredCandidate);
            if (!parsed.success) {
              throw new ValidationError(
                `Agent "${request.agentName}" produced invalid structured output`,
                {
                  issues: parsed.error.issues,
                  rawTextPreview: finalText.slice(0, 400),
                }
              );
            }
            validatedOutput = parsed.data;
          } else {
            validatedOutput = structuredCandidate as TOutput;
          }

          const completedAt = new Date().toISOString();
          const durationMs = Date.now() - startTime;
          const usage = sumUsage(extractTokenUsage(result.usage), finalizeUsage);
          const stepTelemetry: StepTelemetry[] = result.steps.map((step, idx) => {
            const toolNames = (step.toolCalls ?? []).map((tc) => tc.toolName);
            return {
              stepNumber: idx + 1,
              finishReason: step.finishReason,
              usage: extractTokenUsage(step.usage),
              toolCallCount: toolNames.length,
              toolNames,
            };
          });
          const allToolNames = Array.from(new Set(stepTelemetry.flatMap((s) => s.toolNames)));
          const toolCallCount = Math.max(
            totalToolExecutions,
            stepTelemetry.reduce((sum, s) => sum + s.toolCallCount, 0)
          );
          const successfulSteps = Math.max(1, result.steps.length);
          totalModelCalls += successfulSteps;

          const actualCostUsd =
            executionMode === 'live'
              ? extractActualCostUsd(
                  (result as { experimental_providerMetadata?: unknown })
                    .experimental_providerMetadata
                )
              : undefined;
          const costEstimate =
            executionMode === 'live'
              ? estimateModelCostUsd(effectiveModelId, usage)
              : { status: 'simulation' as const, estimatedCostUsd: undefined };

          if (budgetTracker && primaryReservation) {
            const primaryRequests = Math.max(1, successfulSteps - extraStepReservations.length);
            await budgetTracker.reconcileReservation(primaryReservation, {
              actualRequestsUsed: primaryRequests,
              sdkSteps: result.steps.length,
              toolExecutions: toolCallCount,
              retriesIncrement: retryCount,
              usage,
              estimatedCostUsd: costEstimate.estimatedCostUsd,
              actualCostUsd,
            });
            for (const extraRes of extraStepReservations) {
              await budgetTracker.reconcileReservation(extraRes, {
                actualRequestsUsed: 1,
                sdkSteps: 0,
                toolExecutions: 0,
                estimatedCostUsd: 0,
              });
            }
          }
          const budgetSnapshot = budgetTracker?.getSnapshot();

          const telemetry: ModelExecutionTelemetry = {
            executionId,
            agentName: request.agentName,
            agentRole: request.agentRole,
            provider: effectiveProvider,
            modelId: effectiveModelId,
            executionMode,
            startedAt,
            completedAt,
            durationMs,
            stepsUsed: result.steps.length,
            modelCalls: totalModelCalls,
            finishReason: result.finishReason,
            usage,
            stepTelemetry,
            toolCallCount,
            toolNames: allToolNames,
            retryCount,
            ...(costEstimate.estimatedCostUsd !== undefined
              ? { estimatedCostUsd: costEstimate.estimatedCostUsd }
              : {}),
            ...(actualCostUsd !== undefined ? { actualCostUsd } : {}),
            costEstimationStatus: costEstimate.status,
            ...(budgetSnapshot
              ? {
                  remainingRequestsBudget: budgetSnapshot.remainingGenerationRequests,
                  remainingUsdBudget: budgetSnapshot.remainingGenerationUsd,
                  budgetSnapshot,
                }
              : {}),
            outcome: 'succeeded',
          };

          this.onTelemetry?.(telemetry);

          return {
            output: validatedOutput,
            rawText: finalText,
            telemetry,
          };
        } catch (error) {
          let failedAttemptCalls = 0;
          if (attemptStarted) {
            failedAttemptCalls =
              error instanceof ValidationError || NoObjectGeneratedError.isInstance(error)
                ? Math.max(1, stepsCompletedInAttempt)
                : stepsCompletedInAttempt + 1;
            totalModelCalls += failedAttemptCalls;
          }

          if (budgetTracker && primaryReservation) {
            if (!attemptStarted) {
              await budgetTracker.releaseReservation(primaryReservation);
            } else {
              const primaryFailedRequests = Math.max(
                1,
                failedAttemptCalls - extraStepReservations.length
              );
              await budgetTracker.reconcileReservation(primaryReservation, {
                actualRequestsUsed: primaryFailedRequests,
                sdkSteps: stepsCompletedInAttempt,
                toolExecutions: totalToolExecutions,
                failed: true,
              });
              for (const extraRes of extraStepReservations) {
                await budgetTracker.reconcileReservation(extraRes, {
                  actualRequestsUsed: 1,
                  sdkSteps: 0,
                  toolExecutions: 0,
                  estimatedCostUsd: 0,
                  failed: true,
                });
              }
            }
          }

          const effectiveError = budgetAbortError ?? error;
          const callerAborted = Boolean(request.abortSignal?.aborted);
          const deadlineExpired =
            !callerAborted && (deadlineController.signal.aborted || Date.now() >= deadlineMs);

          const classified = classifyModelError(effectiveError, {
            modelId: config.modelId,
            agentRole: request.agentRole,
            provider: effectiveProvider,
            callerAborted,
          });

          const canRetry =
            classified.retryable &&
            !hasExecutedTool &&
            attempt < retryPolicy.maxRetries &&
            !callerAborted &&
            !deadlineExpired;

          if (canRetry) {
            const delayMs = Math.min(
              retryPolicy.maxDelayMs,
              retryPolicy.baseDelayMs * Math.pow(2, attempt)
            );
            const remainingMs = deadlineMs - Date.now();

            if (delayMs > 0 && delayMs >= remainingMs) {
              const timeoutError = classifyModelError(
                new DOMException('Model execution deadline exceeded during backoff', 'TimeoutError'),
                {
                  modelId: config.modelId,
                  agentRole: request.agentRole,
                  provider: effectiveProvider,
                  callerAborted: false,
                }
              );
              const telemetry = buildFailureTelemetry(
                timeoutError.category,
                budgetTracker?.getSnapshot()
              );
              this.onTelemetry?.(telemetry);
              throw timeoutError.normalizedError;
            }

            retryCount++;
            logger.warn('Transient model execution failure, retrying', {
              executionId,
              agentRole: request.agentRole,
              modelId: config.modelId,
              attempt: attempt + 1,
              maxRetries: retryPolicy.maxRetries,
              delayMs,
              category: classified.category,
            });

            if (delayMs > 0) {
              const abortedDuringSleep = await sleepWithAbort(
                delayMs,
                combinedSignal,
                this.sleepFn
              );
              if (abortedDuringSleep || request.abortSignal?.aborted || deadlineController.signal.aborted) {
                const sleepAbortCaller = Boolean(request.abortSignal?.aborted);
                const sleepAbortError = classifyModelError(
                  sleepAbortCaller
                    ? (request.abortSignal?.reason ?? new DOMException('Aborted', 'AbortError'))
                    : (deadlineController.signal.reason ??
                        new DOMException('Model execution timed out during backoff', 'TimeoutError')),
                  {
                    modelId: config.modelId,
                    agentRole: request.agentRole,
                    provider: effectiveProvider,
                    callerAborted: sleepAbortCaller,
                  }
                );
                const telemetry = buildFailureTelemetry(
                  sleepAbortError.category,
                  budgetTracker?.getSnapshot()
                );
                this.onTelemetry?.(telemetry);
                throw sleepAbortError.normalizedError;
              }
            }
            continue;
          }

          const finalClassified = deadlineExpired
            ? classifyModelError(
                deadlineController.signal.reason ??
                  new DOMException('Model execution timed out', 'TimeoutError'),
                {
                  modelId: config.modelId,
                  agentRole: request.agentRole,
                  provider: effectiveProvider,
                  callerAborted: false,
                }
              )
            : classified;

          const telemetry = buildFailureTelemetry(
            finalClassified.category,
            budgetTracker?.getSnapshot()
          );

          this.onTelemetry?.(telemetry);
          throw finalClassified.normalizedError;
        }
      }
    } finally {
      clearTimeout(deadlineTimer);
    }

    throw new ProviderError('Model execution exhausted retry loop unexpectedly.');
  }
}

function sleepWithAbort(
  ms: number,
  signal: AbortSignal,
  sleepFn: (ms: number) => Promise<void>
): Promise<boolean> {
  if (signal.aborted) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const onAbort = () => {
      if (!settled) {
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(true);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    sleepFn(ms).then(
      () => {
        if (!settled) {
          settled = true;
          signal.removeEventListener('abort', onAbort);
          resolve(signal.aborted);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          signal.removeEventListener('abort', onAbort);
          resolve(true);
        }
      }
    );
  });
}

function wrapToolsWithSideEffectGuard(
  tools: Record<string, CoreTool> | undefined,
  onToolInvoked: () => void
): Record<string, CoreTool> | undefined {
  if (!tools) return undefined;
  const wrapped: Record<string, CoreTool> = {};
  for (const [name, tool] of Object.entries(tools)) {
    const originalExecute = tool.execute;
    if (typeof originalExecute === 'function') {
      wrapped[name] = {
        ...tool,
        execute: async (args, options) => {
          onToolInvoked();
          return originalExecute(args, options);
        },
      };
    } else {
      wrapped[name] = tool;
    }
  }
  return wrapped;
}

function estimateConservativeInputTokens(
  system: string,
  prompt: string,
  tools?: Record<string, CoreTool>
): number {
  let toolChars = 0;
  if (tools) {
    for (const [name, tool] of Object.entries(tools)) {
      toolChars += name.length + (tool.description?.length ?? 0);
      try {
        toolChars += JSON.stringify(tool.parameters ?? {}).length;
      } catch {
        toolChars += 500;
      }
    }
  }
  const totalChars = system.length + prompt.length + toolChars;
  // Conservative 0.625 tokens/char (chars / 2 * 1.25 safety margin) for code/JSON-heavy prompts.
  return Math.ceil((totalChars / 2) * 1.25);
}

/** Drop the loop's invalid final text answer (e.g. tool calls written as JSON text) so finalize doesn't echo it. */
function withoutTrailingTextAnswer<T extends { role: string; content: unknown }>(messages: T[]): T[] {
  const last = messages[messages.length - 1];
  const hasToolCall =
    Array.isArray(last?.content) &&
    (last.content as Array<{ type?: string }>).some((part) => part.type === 'tool-call');
  return last?.role === 'assistant' && !hasToolCall ? messages.slice(0, -1) : messages;
}

function sumUsage(
  a: ReturnType<typeof extractTokenUsage>,
  b: ReturnType<typeof extractTokenUsage>
): ReturnType<typeof extractTokenUsage> {
  if (!a || !b) return a ?? b;
  return {
    ...a,
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}

function withJsonSchemaInstruction(system: string, schema: unknown): string {
  let schemaJson = '';
  try {
    schemaJson = JSON.stringify(zodSchema(schema as Parameters<typeof zodSchema>[0]).jsonSchema);
  } catch {
    // Non-zod schema: rely on the agent's own instructions.
  }
  return [
    system,
    '',
    'Use your tools to do the work first. When finished, reply with ONLY a single JSON object (no prose, no markdown fences)' +
      (schemaJson ? ` matching this JSON Schema:\n${schemaJson}` : '.'),
  ].join('\n');
}

function parseJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    // Prose around the object: take the outermost {...}.
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    return trimmed;
  }
}
