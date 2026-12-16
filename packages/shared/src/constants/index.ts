export const AGENT_ROLES = ['orchestrator', 'designer', 'builder', 'qa'] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export const GENERATION_STATUSES = [
  'pending',
  'planning',
  'designing',
  'building',
  'testing',
  'repairing',
  'completed',
  'failed',
] as const;
export type GenerationStatus = (typeof GENERATION_STATUSES)[number];

export const TASK_STATUSES = [
  'pending',
  'in_progress',
  'completed',
  'failed',
  'blocked',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const SANDBOX_STATUSES = [
  'creating',
  'ready',
  'building',
  'running',
  'stopped',
  'destroyed',
  'error',
] as const;
export type SandboxStatus = (typeof SANDBOX_STATUSES)[number];

export const DEFAULT_LIMITS = {
  MAX_REPAIR_ATTEMPTS: 2,
  MAX_ORCHESTRATOR_ITERATIONS: 12,
  MAX_AGENT_STEPS: 15,
  DEFAULT_AGENT_TIMEOUT_MS: 120_000,
  DEFAULT_COMMAND_TIMEOUT_MS: 60_000,
  DEFAULT_BUILD_TIMEOUT_MS: 120_000,
  DEFAULT_SANDBOX_MEMORY_MB: 512,
  DEFAULT_SANDBOX_CPU_LIMIT: 1.0,
} as const;

export const ALLOWED_GENERATION_TRANSITIONS: Record<GenerationStatus, readonly GenerationStatus[]> = {
  pending: ['planning', 'failed'],
  planning: ['designing', 'building', 'testing', 'repairing', 'completed', 'failed'],
  designing: ['planning', 'building', 'failed'],
  building: ['planning', 'testing', 'failed'],
  testing: ['planning', 'repairing', 'completed', 'failed'],
  repairing: ['planning', 'building', 'testing', 'failed'],
  completed: [],
  failed: [],
};

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pending: ['in_progress', 'blocked', 'failed'],
  in_progress: ['completed', 'failed', 'blocked'],
  blocked: ['pending', 'in_progress', 'failed'],
  completed: [],
  failed: ['pending'],
};

export const APPROVED_SANDBOX_COMMANDS = [
  'npm',
  'pnpm',
  'node',
  'npx',
  'vite',
  'next',
  'tsc',
  'ls',
  'cat',
  'mkdir',
  'echo',
] as const;

export const APPROVED_PACKAGES = [
  'react',
  'react-dom',
  'next',
  'vite',
  'tailwindcss',
  'lucide-react',
  'clsx',
  'zod',
  '@types/react',
  '@types/react-dom',
  '@types/node',
  'typescript',
] as const;
