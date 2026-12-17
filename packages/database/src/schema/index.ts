import { doublePrecision, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import type {
  BusinessSpecification,
  DesignSpecification,
  QAReport,
} from '@aakaar/shared';

export const projects = pgTable('projects', {
  id: text('id').primaryKey(),
  userId: text('user_id'),
  name: text('name').notNull(),
  businessSpec: jsonb('business_spec').$type<BusinessSpecification>().notNull(),
  currentGenerationId: text('current_generation_id'),
  claimTokenHash: text('claim_token_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const generations = pgTable('generations', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  userId: text('user_id'),
  goal: text('goal'),
  parentGenerationId: text('parent_generation_id'),
  revisionRequest: text('revision_request'),
  status: text('status').notNull(),
  executionStatus: text('execution_status').notNull().default('pending'),
  validationStatus: text('validation_status').notNull().default('pending'),
  currentPhase: text('current_phase'),
  repairAttempts: integer('repair_attempts').notNull().default(0),
  maxRepairAttempts: integer('max_repair_attempts').notNull().default(2),
  iterationCount: integer('iteration_count').notNull().default(0),
  maxIterations: integer('max_iterations').notNull().default(12),
  previewUrl: text('preview_url'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const tasks = pgTable('tasks', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  assignedAgent: text('assigned_agent').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  status: text('status').notNull(),
  dependsOn: jsonb('depends_on').$type<string[]>().notNull().default([]),
  retryCount: integer('retry_count').notNull().default(0),
  expectedOutput: text('expected_output'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const taskResults = pgTable('task_results', {
  id: text('id').primaryKey(),
  taskId: text('task_id')
    .notNull()
    .references(() => tasks.id, { onDelete: 'cascade' }),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  agentRole: text('agent_role').notNull(),
  success: integer('success').notNull(), // 1 or 0
  output: jsonb('output').$type<Record<string, unknown>>().notNull(),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const agentRuns = pgTable('agent_runs', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  taskId: text('task_id'),
  dependsOn: jsonb('depends_on').$type<string[]>().notNull().default([]),
  agentId: text('agent_id'),
  agentRole: text('agent_role').notNull(),
  provider: text('provider'),
  modelId: text('model_id').notNull(),
  modelCalls: integer('model_calls').notNull().default(1),
  sdkSteps: integer('sdk_steps'),
  toolExecutions: integer('tool_executions'),
  retries: integer('retries'),
  isRepair: integer('is_repair').notNull().default(0),
  executionMode: text('execution_mode').notNull().default('live'),
  status: text('status').notNull(),
  decisionSummary: text('decision_summary'),
  inputSummary: jsonb('input_summary').$type<Record<string, unknown>>(),
  outputSummary: jsonb('output_summary').$type<Record<string, unknown>>(),
  promptTokens: integer('prompt_tokens'),
  completionTokens: integer('completion_tokens'),
  reasoningTokens: integer('reasoning_tokens'),
  totalTokens: integer('total_tokens'),
  estimatedCostUsd: doublePrecision('estimated_cost_usd'),
  actualCostUsd: doublePrecision('actual_cost_usd'),
  remainingRequestsBudget: integer('remaining_requests_budget'),
  remainingUsdBudget: doublePrecision('remaining_usd_budget'),
  durationMs: integer('duration_ms'),
  error: text('error'),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

export const toolInvocations = pgTable('tool_invocations', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  agentRunId: text('agent_run_id'),
  agentRole: text('agent_role').notNull(),
  toolName: text('tool_name').notNull(),
  inputArguments: jsonb('input_arguments').$type<Record<string, unknown>>().notNull(),
  status: text('status').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  completedAt: timestamp('completed_at', { withTimezone: true }).notNull(),
  durationMs: integer('duration_ms').notNull(),
  result: jsonb('result').$type<unknown>(),
  error: text('error'),
});

export const workflowTransitions = pgTable('workflow_transitions', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  fromStatus: text('from_status').notNull(),
  toStatus: text('to_status').notNull(),
  reason: text('reason'),
  timestamp: timestamp('timestamp', { withTimezone: true }).defaultNow().notNull(),
});

export const designSpecifications = pgTable('design_specifications', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  specification: jsonb('specification').$type<DesignSpecification>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const qaReports = pgTable('qa_reports', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  status: text('status').notNull(),
  report: jsonb('report').$type<QAReport>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sandboxSessions = pgTable('sandbox_sessions', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  containerId: text('container_id'),
  workspacePath: text('workspace_path').notNull(),
  status: text('status').notNull(),
  previewUrl: text('preview_url'),
  previewPort: integer('preview_port'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  destroyedAt: timestamp('destroyed_at', { withTimezone: true }),
});

export const fileArtifacts = pgTable('file_artifacts', {
  id: text('id').primaryKey(),
  generationId: text('generation_id')
    .notNull()
    .references(() => generations.id, { onDelete: 'cascade' }),
  path: text('path').notNull(),
  storageKey: text('storage_key'),
  checksum: text('checksum'),
  category: text('category').notNull().default('source'),
  sizeBytes: integer('size_bytes').notNull().default(0),
  contentType: text('content_type').notNull().default('text/plain'),
  createdByAgent: text('created_by_agent').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name'),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
