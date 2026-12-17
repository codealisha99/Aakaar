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

export const DEFAULT_COST_FIRST_MODEL_ID = 'deepseek/deepseek-v4.1-flash-1214';

const DEFAULT_MODEL_IDS: Record<AgentRole, string> = {
  orchestrator: DEFAULT_COST_FIRST_MODEL_ID,
  designer: DEFAULT_COST_FIRST_MODEL_ID,
  builder: DEFAULT_COST_FIRST_MODEL_ID,
  qa: DEFAULT_COST_FIRST_MODEL_ID,
};

export function loadModelConfigs(env: Record<string, string | undefined> = process.env): ModelConfigMap {
  const globalDefault = env.AAKAAR_DEFAULT_MODEL?.trim() || undefined;
  return {
    orchestrator: {
      role: 'orchestrator',
      modelId: env.AAKAAR_MODEL_ORCHESTRATOR || globalDefault || DEFAULT_MODEL_IDS.orchestrator,
      temperature: 0.2,
      maxTokens: 4096,
      maxSteps: DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.orchestrator,
      timeoutMs: DEFAULT_LIMITS.DEFAULT_AGENT_TIMEOUT_MS,
    },
    designer: {
      role: 'designer',
      modelId: env.AAKAAR_MODEL_DESIGNER || globalDefault || DEFAULT_MODEL_IDS.designer,
      temperature: 0.5,
      // Reasoning tokens share this budget; with the design-kit menus the designer reasons
      // ~7k tokens before a ~6-8k spec, which truncated at 12k.
      maxTokens: 24576,
      maxSteps: DEFAULT_LIMITS.PER_AGENT_MODEL_REQUEST_LIMITS.designer,
      timeoutMs: DEFAULT_LIMITS.DEFAULT_AGENT_TIMEOUT_MS,
    },
    builder: {
      role: 'builder',
      modelId: env.AAKAAR_MODEL_BUILDER || globalDefault || DEFAULT_MODEL_IDS.builder,
      temperature: 0.1,
      maxTokens: 16384,
      maxSteps: 8, // per run; the role budget (PER_AGENT_MODEL_REQUEST_LIMITS.builder) spans initial build + repairs
      timeoutMs: DEFAULT_LIMITS.DEFAULT_AGENT_TIMEOUT_MS,
    },
    qa: {
      role: 'qa',
      modelId: env.AAKAAR_MODEL_QA || globalDefault || DEFAULT_MODEL_IDS.qa,
      temperature: 0.1,
      maxTokens: 8192,
      maxSteps: 1, // single JSON-mode judgement per run (workflow supplies build, compliance and browser evidence); QA runs after the build and after each repair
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
