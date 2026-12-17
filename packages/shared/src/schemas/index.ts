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
  // Stage 7 structured onboarding extensions (optional for backward compatibility)
  onboardingMetadata: z.record(z.unknown()).optional(),
  brandIdentity: z.record(z.unknown()).optional(),
  audienceProfile: z.record(z.unknown()).optional(),
  catalogue: z.record(z.unknown()).optional(),
  objectives: z.record(z.unknown()).optional(),
  websiteRequirements: z.record(z.unknown()).optional(),
  designPreferences: z.record(z.unknown()).optional(),
  motionPreferences: z.record(z.unknown()).optional(),
  contentPreferences: z.record(z.unknown()).optional(),
  assets: z.record(z.unknown()).optional(),
  displayRules: z.record(z.unknown()).optional(),
  technicalPreferences: z.record(z.unknown()).optional(),
  rawQuestionnaireAnswers: z.record(z.unknown()).optional(),
});
export type BusinessSpecification = z.infer<typeof BusinessSpecificationSchema>;

export const ProjectSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1).nullish(),
  name: z.string().min(1),
  businessSpec: BusinessSpecificationSchema,
  currentGenerationId: z.string().min(1).nullish(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const ExecutionStatusSchema = z.enum(['pending', 'running', 'completed', 'failed']);
export type ExecutionStatus = z.infer<typeof ExecutionStatusSchema>;

export const ValidationStatusSchema = z.enum([
  'pending',
  'validating',
  'passed',
  'failed',
  'incomplete',
]);
export type ValidationStatus = z.infer<typeof ValidationStatusSchema>;

export const GenerationSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  userId: z.string().min(1).nullish(),
  goal: z.string().optional(),
  parentGenerationId: z.string().min(1).nullish(),
  revisionRequest: z.string().nullish(),
  status: GenerationStatusSchema,
  executionStatus: ExecutionStatusSchema.optional(),
  validationStatus: ValidationStatusSchema.optional(),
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
  provider: z.string().optional(),
  modelId: z.string().min(1),
  modelCalls: z.number().int().min(1).optional(),
  sdkSteps: z.number().int().min(0).optional(),
  toolExecutions: z.number().int().min(0).optional(),
  retries: z.number().int().min(0).optional(),
  isRepair: z.boolean().optional(),
  executionMode: ExecutionModeSchema.default('live'),
  status: z.enum(['running', 'completed', 'failed']),
  decisionSummary: z.string().optional(),
  inputSummary: z.record(z.unknown()).optional(),
  outputSummary: z.record(z.unknown()).optional(),
  promptTokens: z.number().int().min(0).optional(),
  completionTokens: z.number().int().min(0).optional(),
  reasoningTokens: z.number().int().min(0).optional(),
  totalTokens: z.number().int().min(0).optional(),
  estimatedCostUsd: z.number().min(0).optional(),
  actualCostUsd: z.number().min(0).optional(),
  remainingRequestsBudget: z.number().int().min(0).optional(),
  remainingUsdBudget: z.number().min(0).optional(),
  durationMs: z.number().int().min(0).optional(),
  error: z.string().optional(),
  startedAt: z.string().datetime(),
  completedAt: z.string().datetime().optional(),
});
export type AgentRun = z.infer<typeof AgentRunSchema>;

export const FactProvenanceSchema = z.enum([
  'owner_confirmed',
  'inferred',
  'unknown',
  'needs_confirmation',
]);
export type FactProvenance = z.infer<typeof FactProvenanceSchema>;

export const ProvenancedFactSchema = z.object({
  field: z.string().min(1),
  value: z.string().nullable().optional(),
  provenance: FactProvenanceSchema,
  note: z.string().optional(),
});
export type ProvenancedFact = z.infer<typeof ProvenancedFactSchema>;

export const BusinessIdentitySchema = z.object({
  businessName: z.string().min(1),
  category: z.string().min(1),
  brandPositioning: z.string().min(1),
  uniqueDifferentiators: z.array(z.string()).default([]),
  brandPersonality: z.array(z.string()).default([]),
  facts: z.array(ProvenancedFactSchema).default([]),
});
export type BusinessIdentity = z.infer<typeof BusinessIdentitySchema>;

export const AudienceProfileSchema = z.object({
  primaryAudience: z.string().min(1),
  secondaryAudience: z.string().optional(),
  needs: z.array(z.string()).default([]),
  expectations: z.array(z.string()).default([]),
  mainConversionObjective: z.string().min(1),
});
export type AudienceProfile = z.infer<typeof AudienceProfileSchema>;

export const CustomerJourneySchema = z.object({
  entryPoints: z.array(z.string()).default([]),
  visitorPriorities: z.array(z.string()).default([]),
  navigationFlow: z.array(z.string()).default([]),
  primaryConversionPath: z.string().min(1),
  secondaryConversionPaths: z.array(z.string()).default([]),
});
export type CustomerJourney = z.infer<typeof CustomerJourneySchema>;

export const MotionSpecificationSchema = z.object({
  enabled: z.boolean().default(true),
  useGsap: z.boolean().default(false),
  motionPrinciples: z.array(z.string()).default([]),
  entranceAnimations: z.array(z.string()).default([]),
  scrollAnimations: z.array(z.string()).default([]),
  hoverInteractions: z.array(z.string()).default([]),
  timing: z.string().default('200ms-450ms'),
  easing: z.string().default('cubic-bezier(0.22, 1, 0.36, 1)'),
  reducedMotionBehavior: z.string().default('Disable transforms and transitions under prefers-reduced-motion: reduce'),
});
export type MotionSpecification = z.infer<typeof MotionSpecificationSchema>;

export const AssetUsageSpecificationSchema = z.object({
  uploadedLogoKey: z.string().nullable().default(null),
  uploadedImageKeys: z.array(z.string()).default([]),
  wordmarkDirection: z.string().optional(),
  placeholderStrategy: z.string().default('Explicit styled placeholders; never claim real photography exists'),
});
export type AssetUsageSpecification = z.infer<typeof AssetUsageSpecificationSchema>;

export const ContentSpecificationSchema = z.object({
  tone: z.array(z.string()).default([]),
  writingStyle: z.string().default('Concise editorial'),
  avoidClaims: z.array(z.string()).default([]),
});
export type ContentSpecification = z.infer<typeof ContentSpecificationSchema>;

export const BuilderInstructionsSchema = z.object({
  requiredRoutes: z.array(z.string()).default([]),
  requiredComponents: z.array(z.string()).default([]),
  approvedDependencies: z.array(z.string()).default([]),
  implementationNotes: z.array(z.string()).default([]),
});
export type BuilderInstructions = z.infer<typeof BuilderInstructionsSchema>;

export const UnresolvedQuestionsSchema = z.object({
  missingInformation: z.array(z.string()).default([]),
  assumptions: z.array(z.string()).default([]),
  decisionsRequiringConfirmation: z.array(z.string()).default([]),
});
export type UnresolvedQuestions = z.infer<typeof UnresolvedQuestionsSchema>;

export const DesignSpecificationSchema = z.object({
  id: z.string().min(1).optional(),
  generationId: z.string().min(1).optional(),
  version: z.number().int().min(1).default(1),
  designDirection: z.string().min(1),
  brandInterpretation: z.string().min(1),
  /** Design-kit style preset the site is built on (see @aakaar/design-kit). */
  stylePresetId: z.string().min(1).optional(),
  /** Stock-photo search queries used when the owner supplied no photos. */
  photoQueries: z.array(z.string().min(1)).max(8).optional(),
  businessIdentity: BusinessIdentitySchema.optional(),
  audienceProfile: AudienceProfileSchema.optional(),
  customerJourney: CustomerJourneySchema.optional(),
  motionSpecification: MotionSpecificationSchema.optional(),
  assetUsage: AssetUsageSpecificationSchema.optional(),
  contentSpecification: ContentSpecificationSchema.optional(),
  builderInstructions: BuilderInstructionsSchema.optional(),
  unresolvedQuestions: UnresolvedQuestionsSchema.optional(),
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
          /** Design-kit section variant id this section starts from. */
          kitVariant: z.string().min(1).optional(),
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

export const ImplementationManifestSchema = z.object({
  requiredPages: z.array(z.string()).default([]),
  implementedPages: z.array(z.string()).default([]),
  requiredSections: z.array(z.string()).default([]),
  implementedSections: z.array(z.string()).default([]),
  requiredComponents: z.array(z.string()).default([]),
  implementedComponents: z.array(z.string()).default([]),
  requiredInteractions: z.array(z.string()).default([]),
  implementedInteractions: z.array(z.string()).default([]),
  designTokensUsed: z.record(z.string()).default({}),
  outstandingRequirements: z.array(z.string()).default([]),
});
export type ImplementationManifest = z.infer<typeof ImplementationManifestSchema>;

export const ComplianceViolationSchema = z.object({
  requirementId: z.string().min(1),
  category: z.enum([
    'page_coverage',
    'component_coverage',
    'design_tokens',
    'navigation_interaction',
    'responsive',
    'accessibility',
    'manifest_integrity',
  ]),
  severity: z.enum(['critical', 'high', 'medium', 'low']),
  description: z.string().min(1),
  filePath: z.string().optional(),
});
export type ComplianceViolation = z.infer<typeof ComplianceViolationSchema>;

export const DesignComplianceReportSchema = z.object({
  overallStatus: z.enum(['passed', 'failed', 'passed_with_warnings']),
  passed: z.array(z.string()).default([]),
  failed: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
  missingRequirements: z.array(z.string()).default([]),
  violations: z.array(ComplianceViolationSchema).default([]),
  coverage: z.object({
    pages: z.number().min(0).max(1),
    sections: z.number().min(0).max(1),
    components: z.number().min(0).max(1),
    tokens: z.number().min(0).max(1),
    interactions: z.number().min(0).max(1),
    accessibility: z.number().min(0).max(1),
  }),
});
export type DesignComplianceReport = z.infer<typeof DesignComplianceReportSchema>;

export const BuildValidationReportSchema = z.object({
  projectType: z.enum(['static_html', 'framework', 'unknown']),
  packageManager: z.enum(['npm', 'pnpm', 'none']).default('none'),
  buildExecuted: z.boolean(),
  isFakeBuild: z.boolean().default(false),
  passed: z.boolean(),
  exitCode: z.number().int(),
  durationMs: z.number().int().min(0),
  stdout: z.string().default(''),
  stderr: z.string().default(''),
  missingDependencies: z.array(z.string()).default([]),
  validatedAssets: z.array(z.string()).default([]),
  entryPoints: z.array(z.string()).default([]),
  staticChecks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      detail: z.string().optional(),
    })
  ).default([]),
  errors: z.array(z.string()).default([]),
});
export type BuildValidationReport = z.infer<typeof BuildValidationReportSchema>;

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
  implementationManifest: ImplementationManifestSchema.optional(),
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
  qaExecutionId: z.string().optional(),
  browserContextId: z.string().optional(),
  status: z.enum(['passed', 'failed', 'needs_review']),
  executionMode: z.enum(['real_browser', 'static_validation', 'simulated']).optional(),
  browserName: z.string().optional(),
  browserVersion: z.string().optional(),
  pagesTested: z.array(z.string()).optional(),
  viewportsTested: z
    .array(
      z.object({
        name: z.string(),
        width: z.number().int(),
        height: z.number().int(),
        hasHorizontalOverflow: z.boolean(),
        passed: z.boolean(),
      })
    )
    .optional(),
  functionalTests: z
    .array(
      z.object({
        name: z.string(),
        passed: z.boolean(),
        detail: z.string().optional(),
      })
    )
    .optional(),
  accessibilityResults: z
    .object({
      engine: z.string(),
      violationCount: z.number().int().min(0),
      violations: z.array(
        z.object({
          id: z.string(),
          impact: z.string().optional(),
          description: z.string(),
          nodes: z.number().int().min(0),
        })
      ),
    })
    .optional(),
  consoleErrors: z.array(z.string()).optional(),
  networkErrors: z.array(z.string()).optional(),
  screenshots: z.array(z.string()).optional(),
  failedAssertions: z.array(z.string()).optional(),
  initialQaOutcome: z.enum(['passed', 'failed', 'needs_review']).optional(),
  postRepairQaOutcome: z.enum(['passed', 'failed', 'needs_review']).optional(),
  originalFailuresResolved: z.boolean().optional(),
  agentSummary: z.string().optional(),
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

export const EditQuestionSchema = z.object({
  id: z.string().min(1).max(32),
  question: z.string().min(1).max(300),
  why: z.string().min(1).max(300),
  options: z.array(z.string().min(1).max(120)).min(2).max(4),
  allowFreeText: z.boolean(),
});
export type EditQuestion = z.infer<typeof EditQuestionSchema>;

export const EditSuggestionsSchema = z.object({
  generationId: z.string().min(1),
  questions: z.array(EditQuestionSchema).min(3).max(5),
});
export type EditSuggestions = z.infer<typeof EditSuggestionsSchema>;
