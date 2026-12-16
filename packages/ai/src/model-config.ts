import { AgentRole, ConfigurationError, DEFAULT_LIMITS } from '@aakaar/shared';

export interface AgentModelConfig {
  role: AgentRole;
  modelId: string;
  temperature: number;
  maxTokens: number;
  maxSteps: number;
  timeoutMs: number;
}

export interface ModelConfigMap {
  orchestrator: AgentModelConfig;
  designer: AgentModelConfig;
  builder: AgentModelConfig;
  qa: AgentModelConfig;
}

const DEFAULT_MODEL_IDS: Record<AgentRole, string> = {
  orchestrator: 'anthropic/claude-3.5-sonnet',
  designer: 'anthropic/claude-3.5-sonnet',
  builder: 'anthropic/claude-3.5-sonnet',
  qa: 'openai/gpt-4o-mini',
};

export function loadModelConfigs(env: Record<string, string | undefined> = process.env): ModelConfigMap {
  return {
    orchestrator: {
      role: 'orchestrator',
      modelId: env.AAKAAR_MODEL_ORCHESTRATOR || DEFAULT_MODEL_IDS.orchestrator,
      temperature: 0.2,
      maxTokens: 2048,
      maxSteps: 8,
      timeoutMs: DEFAULT_LIMITS.DEFAULT_AGENT_TIMEOUT_MS,
    },
    designer: {
      role: 'designer',
      modelId: env.AAKAAR_MODEL_DESIGNER || DEFAULT_MODEL_IDS.designer,
      temperature: 0.5,
      maxTokens: 4096,
      maxSteps: 10,
      timeoutMs: DEFAULT_LIMITS.DEFAULT_AGENT_TIMEOUT_MS,
    },
    builder: {
      role: 'builder',
      modelId: env.AAKAAR_MODEL_BUILDER || DEFAULT_MODEL_IDS.builder,
      temperature: 0.1,
      maxTokens: 8192,
      maxSteps: DEFAULT_LIMITS.MAX_AGENT_STEPS,
      timeoutMs: DEFAULT_LIMITS.DEFAULT_AGENT_TIMEOUT_MS,
    },
    qa: {
      role: 'qa',
      modelId: env.AAKAAR_MODEL_QA || DEFAULT_MODEL_IDS.qa,
      temperature: 0.1,
      maxTokens: 4096,
      maxSteps: 12,
      timeoutMs: DEFAULT_LIMITS.DEFAULT_AGENT_TIMEOUT_MS,
    },
  };
}

export function getModelConfigForRole(
  role: AgentRole,
  overrides?: Partial<AgentModelConfig>,
  env: Record<string, string | undefined> = process.env
): AgentModelConfig {
  const configs = loadModelConfigs(env);
  const base = configs[role];
  if (!base) {
    throw new ConfigurationError(`Unknown agent role for model configuration: ${role}`);
  }
  return {
    ...base,
    ...overrides,
    role,
  };
}
