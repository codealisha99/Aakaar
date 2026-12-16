import { describe, expect, it } from 'vitest';
import {
  createOpenRouterClient,
  getModelConfigForRole,
  normalizeProviderError,
  OPENROUTER_DEFAULT_BASE_URL,
  validateOpenRouterApiKey,
} from '../../packages/ai/src/index.js';
import { ConfigurationError, ProviderError } from '@aakaar/shared';

describe('OpenRouter Client & Model Configuration', () => {
  it('throws ConfigurationError when OPENROUTER_API_KEY is missing or placeholder', () => {
    expect(() => validateOpenRouterApiKey(undefined)).toThrow(ConfigurationError);
    expect(() => validateOpenRouterApiKey('')).toThrow(ConfigurationError);
    expect(() => validateOpenRouterApiKey('sk-or-v1-your-key-here')).toThrow(ConfigurationError);
    expect(() => createOpenRouterClient({ env: {} })).toThrow(ConfigurationError);
  });

  it('creates OpenRouter client with default baseURL and per-agent model configs', () => {
    const client = createOpenRouterClient({
      env: {
        OPENROUTER_API_KEY: 'sk-or-v1-test-valid-key',
        AAKAAR_MODEL_ORCHESTRATOR: 'openai/gpt-4o',
        AAKAAR_MODEL_QA: 'anthropic/claude-3-haiku',
      },
    });
    expect(client.baseURL).toBe(OPENROUTER_DEFAULT_BASE_URL);

    const orch = client.getModelForAgent('orchestrator');
    expect(orch.config.modelId).toBe('openai/gpt-4o');

    const qa = client.getModelForAgent('qa');
    expect(qa.config.modelId).toBe('anthropic/claude-3-haiku');
  });

  it('uses distinct default model configs per role', () => {
    const designer = getModelConfigForRole('designer', undefined, {});
    const builder = getModelConfigForRole('builder', undefined, {});
    expect(designer.role).toBe('designer');
    expect(builder.role).toBe('builder');
    expect(builder.maxSteps).toBeGreaterThan(designer.maxSteps);
  });

  it('normalizes 429 rate-limit and timeout errors into ProviderError', () => {
    const rateLimit = normalizeProviderError({ statusCode: 429, message: 'Too many requests' });
    expect(rateLimit).toBeInstanceOf(ProviderError);
    expect(rateLimit.message).toContain('429');

    const timeout = normalizeProviderError({ name: 'AbortError', message: 'timeout' });
    expect(timeout).toBeInstanceOf(ProviderError);
    expect(timeout.message).toContain('timed out');
  });
});
