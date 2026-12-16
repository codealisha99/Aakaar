import { z } from 'zod';
import {
  AGENT_ROLES,
  GENERATION_STATUSES,
  SANDBOX_STATUSES,
  TASK_STATUSES,
} from '../constants/index.js';

export const AgentRoleSchema = z.enum(AGENT_ROLES);
export const GenerationStatusSchema = z.enum(GENERATION_STATUSES);
export const TaskStatusSchema = z.enum(TASK_STATUSES);
export const SandboxStatusSchema = z.enum(SANDBOX_STATUSES);

export const BusinessSpecificationSchema = z.object({
  businessName: z.string().min(1),
  industry: z.string().min(1),
  tagline: z.string().optional(),
  description: z.string().min(1),
  targetAudience: z.string().min(1),
  brandTone: z.string().min(1),
  productsOrServices: z.array(
    z.object({
      name: z.string().min(1),
      description: z.string().min(1),
      price: z.string().optional(),
    })
  ),
  pagesRequested: z.array(z.string().min(1)).default(['home']),
  contactInfo: z
    .object({
      email: z.string().optional(),
      phone: z.string().optional(),
      address: z.string().optional(),
      hours: z.string().optional(),
    })
    .optional(),
  brandColors: z.array(z.string()).optional(),
  constraints: z.array(z.string()).optional(),
});
export type BusinessSpecification = z.infer<typeof BusinessSpecificationSchema>;

export const ProjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  businessSpec: BusinessSpecificationSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const GenerationSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  status: GenerationStatusSchema,
  currentPhase: z.string().optional(),
  repairAttempts: z.number().int().min(0).default(0),
  maxRepairAttempts: z.number().int().min(0).default(2),
  iterationCount: z.number().int().min(0).default(0),
  maxIterations: z.number().int().min(1).default(12),
  previewUrl: z.string().optional(),
  errorMessage: z.string().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  completedAt: z.string().datetime().optional(),
});
export type Generation = z.infer<typeof GenerationSchema>;

export const TaskSchema = z.object({
  id: z.string().min(1),
  generationId: z.string().min(1),
  assignedAgent: AgentRoleSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  status: TaskStatusSchema,
  dependsOn: z.array(z.string()).default([]),
  retryCount: z.number().int().min(0).default(0),
  expectedOutput: z.string().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Task = z.infer<typeof TaskSchema>;

export const TaskResultSchema = z.object({
  id: z.string().min(1),
  taskId: z.string().min(1),
  generationId: z.string().min(1),
  agentRole: AgentRoleSchema,
  success: z.boolean(),
  output: z.record(z.unknown()),
  error: z.string().optional(),
  createdAt: z.string().datetime(),
});
export type TaskResult = z.infer<typeof TaskResultSchema>;

export const ExecutionModeSchema = z.enum(['simulation', 'live']);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const ToolInvocationRecordSchema = z.object({
  id: z.string().min(1),
  generationId: z.string().min(1),
  agentRunId: z.string().optional(),
  agentRole: AgentRoleSchema,
  toolName: z.string().min(1),
  inputArguments: z.record(z.unknown()),
  status: z.enum(['success', 'error', 'denied']),
  startedAt: z.string().datetime(),
  completedAt: z.string().datetime(),
  durationMs: z.number().int().min(0),
  result: z.unknown().optional(),
  error: z.string().optional(),
});
export type ToolInvocationRecord = z.infer<typeof ToolInvocationRecordSchema>;

export const WorkflowTransitionRecordSchema = z.object({
  id: z.string().min(1),
  generationId: z.string().min(1),
  fromStatus: GenerationStatusSchema,
  toStatus: GenerationStatusSchema,
  reason: z.string().optional(),
  timestamp: z.string().datetime(),
});
export type WorkflowTransitionRecord = z.infer<typeof WorkflowTransitionRecordSchema>;

export const AgentRunSchema = z.object({
  id: z.string().min(1),
  generationId: z.string().min(1),
  taskId: z.string().optional(),
  dependsOn: z.array(z.string()).default([]),
  agentId: z.string().optional(),
  agentRole: AgentRoleSchema,
  modelId: z.string().min(1),
  executionMode: ExecutionModeSchema.default('live'),
  status: z.enum(['running', 'completed', 'failed']),
  decisionSummary: z.string().optional(),
  inputSummary: z.record(z.unknown()).optional(),
  outputSummary: z.record(z.unknown()).optional(),
  promptTokens: z.number().int().min(0).optional(),
  completionTokens: z.number().int().min(0).optional(),
  totalTokens: z.number().int().min(0).optional(),
  durationMs: z.number().int().min(0).optional(),
  error: z.string().optional(),
  startedAt: z.string().datetime(),
  completedAt: z.string().datetime().optional(),
});
export type AgentRun = z.infer<typeof AgentRunSchema>;

export const DesignSpecificationSchema = z.object({
  id: z.string().min(1).optional(),
  generationId: z.string().min(1).optional(),
  version: z.number().int().min(1).default(1),
  designDirection: z.string().min(1),
  brandInterpretation: z.string().min(1),
  colorTokens: z.object({
    primary: z.string().min(1),
    secondary: z.string().min(1),
    accent: z.string().min(1),
    background: z.string().min(1),
    surface: z.string().min(1),
    textPrimary: z.string().min(1),
    textSecondary: z.string().min(1),
  }),
  typography: z.object({
    headingFont: z.string().min(1),
    bodyFont: z.string().min(1),
    scale: z.record(z.string()),
  }),
  spacingSystem: z.object({
    unit: z.string().min(1),
    sectionPadding: z.string().min(1),
    containerMaxWidth: z.string().min(1),
  }),
  pageStructure: z.array(
    z.object({
      route: z.string().min(1),
      title: z.string().min(1),
      sections: z.array(
        z.object({
          name: z.string().min(1),
          purpose: z.string().min(1),
          contentSummary: z.string().min(1),
        })
      ),
    })
  ),
  componentSpecifications: z.array(
    z.object({
      name: z.string().min(1),
      purpose: z.string().min(1),
      props: z.array(z.string()).default([]),
      behavior: z.string().min(1),
    })
  ),
  responsiveRules: z.array(z.string().min(1)),
  interactionRequirements: z.array(z.string().min(1)),
  accessibilityRequirements: z.array(z.string().min(1)),
  sourceReferences: z.array(z.string()).default([]),
  assumptions: z.array(z.string()).default([]),
});
export type DesignSpecification = z.infer<typeof DesignSpecificationSchema>;

export const BuilderOutputSchema = z.object({
  filesCreated: z.array(z.string()),
  filesModified: z.array(z.string()),
  dependenciesAdded: z.array(z.string()),
  buildResult: z.object({
    success: z.boolean(),
    exitCode: z.number().int(),
    summary: z.string(),
    logs: z.string().optional(),
  }),
  errorsEncountered: z.array(z.string()),
  remainingWork: z.array(z.string()),
  previewInfo: z
    .object({
      url: z.string().optional(),
      port: z.number().int().optional(),
      status: z.string(),
    })
    .optional(),
});
export type BuilderOutput = z.infer<typeof BuilderOutputSchema>;

export const QAIssueSchema = z.object({
  severity: z.enum(['critical', 'high', 'medium', 'low']),
  category: z.enum(['responsive', 'visual', 'functionality', 'accessibility']),
  description: z.string().min(1),
  affected_page: z.string().min(1),
  suggested_fix: z.string().min(1),
});
export type QAIssue = z.infer<typeof QAIssueSchema>;

export const QAReportSchema = z.object({
  id: z.string().min(1).optional(),
  generationId: z.string().min(1).optional(),
  status: z.enum(['passed', 'failed', 'needs_review']),
  summary: z.string().min(1),
  issues: z.array(QAIssueSchema),
  checksRun: z.array(z.string()).default([]),
  createdAt: z.string().datetime().optional(),
});
export type QAReport = z.infer<typeof QAReportSchema>;

export const OrchestratorDecisionSchema = z.object({
  decision: z.enum(['delegate', 'request_repair', 'complete', 'fail']),
  agent: z.enum(['designer', 'builder', 'qa']).optional(),
  task: z.string().optional(),
  reason: z.string().min(1),
  expected_output: z.string().optional(),
  repairTarget: z.string().optional(),
  summary: z.string().optional(),
});
export type OrchestratorDecision = z.infer<typeof OrchestratorDecisionSchema>;

export const SandboxSessionSchema = z.object({
  id: z.string().min(1),
  generationId: z.string().min(1),
  provider: z.string().min(1),
  containerId: z.string().optional(),
  workspacePath: z.string().min(1),
  status: SandboxStatusSchema,
  previewUrl: z.string().optional(),
  previewPort: z.number().int().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  destroyedAt: z.string().datetime().optional(),
});
export type SandboxSession = z.infer<typeof SandboxSessionSchema>;

export const FileArtifactSchema = z.object({
  id: z.string().min(1),
  generationId: z.string().min(1),
  path: z.string().min(1),
  storageKey: z.string().optional(),
  checksum: z.string().optional(),
  category: z.enum(['source', 'manifest', 'spec', 'report', 'log', 'screenshot', 'summary']).default('source'),
  sizeBytes: z.number().int().min(0),
  contentType: z.string().default('text/plain'),
  createdByAgent: AgentRoleSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type FileArtifact = z.infer<typeof FileArtifactSchema>;
