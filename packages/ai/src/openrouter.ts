import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV1 } from 'ai';
import {
  AgentRole,
  ConfigurationError,
  ProviderError,
} from '@aakaar/shared';
import { AgentModelConfig, getModelConfigForRole } from './model-config.js';
import type { ModelProvider } from './model-execution-service.js';

export const OPENROUTER_DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';

export interface OpenRouterClientOptions {
  apiKey?: string;
  baseURL?: string;
  siteUrl?: string;
  appName?: string;
  env?: Record<string, string | undefined>;
  /**
   * Optional OpenRouter provider routing constraint (e.g. max_price per 1M tokens)
   * injected into Chat Completions request bodies.
   */
  providerRouting?: {
    maxPrice?: {
      prompt: number;
      completion: number;
    };
    allowFallbacks?: boolean;
    order?: string[];
  };
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
}

export interface OpenRouterClient extends ModelProvider {
  readonly name: 'openrouter';
  readonly baseURL: string;
  getModel(modelId: string): LanguageModelV1;
  getModelForAgent(role: AgentRole, overrides?: Partial<AgentModelConfig>): {
    model: LanguageModelV1;
    config: AgentModelConfig;
  };
}

const PLACEHOLDER_KEYS = new Set([
  '',
  'sk-or-v1-your-key-here',
  'your-api-key',
  'changeme',
]);

export function validateOpenRouterApiKey(apiKey: string | undefined): string {
  const trimmed = apiKey?.trim() ?? '';
  if (!trimmed || PLACEHOLDER_KEYS.has(trimmed)) {
    throw new ConfigurationError(
      'OPENROUTER_API_KEY is missing or set to a placeholder. Set a valid OpenRouter API key in your environment.'
    );
  }
  return trimmed;
}

export function createOpenRouterClient(options: OpenRouterClientOptions = {}): OpenRouterClient {
  const env = options.env ?? process.env;
  const apiKey = validateOpenRouterApiKey(options.apiKey ?? env.OPENROUTER_API_KEY);
  const baseURL = options.baseURL ?? env.OPENROUTER_BASE_URL ?? OPENROUTER_DEFAULT_BASE_URL;
  const siteUrl = options.siteUrl ?? env.OPENROUTER_SITE_URL ?? 'https://aakaarstudio.vercel.app';
  const appName = options.appName ?? env.OPENROUTER_APP_NAME ?? 'Aakaar';

  // Reasoning models spend hidden tokens from the same max_tokens budget; cap the effort so
  // agents still emit their JSON answer (empty content otherwise). Override with AAKAAR_REASONING_EFFORT.
  const reasoningEffort = env.AAKAAR_REASONING_EFFORT ?? 'low';

  const customFetch: typeof fetch = async (input, init) => {
    if (init?.body && typeof init.body === 'string') {
      try {
        const parsed = JSON.parse(init.body) as Record<string, unknown>;
        const providerPayload: Record<string, unknown> = {};
        if (options.providerRouting?.maxPrice) {
          providerPayload.max_price = options.providerRouting.maxPrice;
        }
        if (options.providerRouting?.allowFallbacks !== undefined) {
          providerPayload.allow_fallbacks = options.providerRouting.allowFallbacks;
        }
        if (options.providerRouting?.order) {
          providerPayload.order = options.providerRouting.order;
        }
        if (Object.keys(providerPayload).length > 0 && !parsed.provider) {
          parsed.provider = providerPayload;
        }
        if (reasoningEffort !== 'default' && !parsed.reasoning) {
          parsed.reasoning = { effort: reasoningEffort };
        }
        init = { ...init, body: JSON.stringify(parsed) };
      } catch {
        // Non-JSON body; forward unmodified
      }
    }
    return fetch(input, init);
  };

  const provider = createOpenAICompatible({
    name: 'openrouter',
    baseURL,
    apiKey,
    headers: {
      'HTTP-Referer': siteUrl,
      'X-Title': appName,
    },
    fetch: customFetch,
  });

  return {
    name: 'openrouter',
    baseURL,
    getModel(modelId: string): LanguageModelV1 {
      if (!modelId || !modelId.trim()) {
        throw new ConfigurationError('Model ID must be a non-empty string.');
      }
      return provider.chatModel(modelId);
    },
    getModelForAgent(role: AgentRole, overrides?: Partial<AgentModelConfig>) {
      const config = getModelConfigForRole(role, overrides, env);
      return {
        model: provider.chatModel(config.modelId),
        config,
      };
    },
  };
}

export function normalizeProviderError(error: unknown, context?: { modelId?: string; agentRole?: AgentRole }): ProviderError {
  if (error instanceof ProviderError) {
    return error;
  }
  const errObj = error as { statusCode?: number; message?: string; name?: string } | undefined;
  const statusCode = errObj?.statusCode;
  const rawMessage = errObj?.message ?? String(error);

  if (statusCode === 429) {
    return new ProviderError(
      `OpenRouter rate limit exceeded (429): ${rawMessage}`,
      { statusCode, ...context },
      error
    );
  }
  if (statusCode === 401 || statusCode === 403) {
    return new ProviderError(
      `OpenRouter authentication failed (${statusCode}). Verify OPENROUTER_API_KEY.`,
      { statusCode, ...context },
      error
    );
  }
  if (errObj?.name === 'AbortError' || rawMessage.toLowerCase().includes('timeout')) {
    return new ProviderError(
      `OpenRouter request timed out: ${rawMessage}`,
      { statusCode, timeout: true, ...context },
      error
    );
  }

  return new ProviderError(
    `OpenRouter provider error: ${rawMessage}`,
    { statusCode, ...context },
    error
  );
}

export function extractTokenUsage(usage?: {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
}): TokenUsage | undefined {
  if (!usage) return undefined;
  const promptTokens = usage.promptTokens ?? 0;
  const completionTokens = usage.completionTokens ?? 0;
  const totalTokens = usage.totalTokens ?? promptTokens + completionTokens;
  const reasoningTokens =
    typeof usage.reasoningTokens === 'number' && Number.isFinite(usage.reasoningTokens)
      ? usage.reasoningTokens
      : undefined;
  return {
    promptTokens,
    completionTokens,
    totalTokens,
    ...(reasoningTokens !== undefined ? { reasoningTokens } : {}),
  };
}

export function extractActualCostUsd(providerMetadata?: unknown): number | undefined {
  if (!providerMetadata || typeof providerMetadata !== 'object') return undefined;
  const meta = providerMetadata as Record<string, unknown>;
  const openrouter = meta.openrouter as Record<string, unknown> | undefined;
  const usage = openrouter?.usage as Record<string, unknown> | undefined;
  const candidate = usage?.cost ?? openrouter?.cost ?? meta.cost;
  if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) {
    return candidate;
  }
  return undefined;
}
