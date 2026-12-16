import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV1 } from 'ai';
import {
  AgentRole,
  ConfigurationError,
  ProviderError,
} from '@aakaar/shared';
import { AgentModelConfig, getModelConfigForRole } from './model-config.js';

export const OPENROUTER_DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';

export interface OpenRouterClientOptions {
  apiKey?: string;
  baseURL?: string;
  siteUrl?: string;
  appName?: string;
  env?: Record<string, string | undefined>;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface OpenRouterClient {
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
  const siteUrl = options.siteUrl ?? env.OPENROUTER_SITE_URL ?? 'https://aakaar.local';
  const appName = options.appName ?? env.OPENROUTER_APP_NAME ?? 'Aakaar';

  const provider = createOpenAICompatible({
    name: 'openrouter',
    baseURL,
    apiKey,
    headers: {
      'HTTP-Referer': siteUrl,
      'X-Title': appName,
    },
  });

  return {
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
}): TokenUsage | undefined {
  if (!usage) return undefined;
  const promptTokens = usage.promptTokens ?? 0;
  const completionTokens = usage.completionTokens ?? 0;
  const totalTokens = usage.totalTokens ?? promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}
