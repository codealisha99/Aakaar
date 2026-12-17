import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { LanguageModelV1 } from 'ai';
import {
  AakaarError,
  BuilderOutput,
  BuildValidationReport,
  ConfigurationError,
  ConsoleLogger,
  DesignComplianceReport,
  DesignSpecification,
  Generation,
  Logger,
  NotFoundError,
  ObjectStorageAdapter,
  OrchestratorDecision,
  Project,
  QAReport,
  sanitizeValue,
} from '@aakaar/shared';
import {
  BuilderAgent,
  DesignerAgent,
  OrchestratorAgent,
  QAAgent,
  type AgentExecutionDependencies,
} from '@aakaar/agents';
import {
  type DevelopmentSpendingTracker,
  type GenerationBudgetConfig,
  GenerationBudgetTracker,
  ModelExecutionService,
  type ModelProvider,
  type OpenRouterClient,
} from '@aakaar/ai';
import type { AakaarRepository } from '@aakaar/database';
import type { SandboxManager } from '@aakaar/sandbox';
import type { BrowserController, ToolRegistry } from '@aakaar/tools';
import { applySpecColors, findStockPhotos, getPreset, kitSiteFiles, type StockPhoto } from '@aakaar/design-kit';
import { ArtifactPersistenceService } from './artifact-persistence.js';
import { validateDesignCompliance } from './design-compliance.js';

export interface WorkflowStepExecutor {
  do<T>(name: string, fn: () => Promise<T>): Promise<T>;
}

export class LocalWorkflowStepExecutor implements WorkflowStepExecutor {
  constructor(private readonly logger: Logger = new ConsoleLogger('LocalWorkflowStep')) {}

  async do<T>(name: string, fn: () => Promise<T>): Promise<T> {
    this.logger.info(`Executing workflow step: ${name}`);
    return fn();
  }
}

export interface GenerationRevisionPayload {
  parentGenerationId: string;
  instructions: string;
}

export interface GenerationWorkflowPayload {
  generationId: string;
  projectId: string;
  goal?: string;
  retainSandboxOnSuccess?: boolean;
  revision?: GenerationRevisionPayload;
  /** Epoch ms by which the run must wrap up (serverless time limit). Repairs are skipped past it. */
  deadlineAt?: number;
}

/** A repair (Builder + validation + QA) takes ~60–120s; don't start one with less time left. */
const REPAIR_TIME_BUDGET_MS = 120_000;

const WORKSPACE_PREFIX = 'workspace/';
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|avif|gif|svg)$/i;

/** Images the owner uploaded through discovery (stored references only). */
function hasUploadedImages(spec: Project['businessSpec']): boolean {
  const refs = (spec.assets as { uploadedAssetReferences?: unknown } | undefined)?.uploadedAssetReferences;
  return Array.isArray(refs) && refs.some(
    (ref) => typeof ref === 'object' && ref !== null &&
      String((ref as { mimeType?: unknown }).mimeType ?? '').startsWith('image/') &&
      Boolean((ref as { r2ObjectKey?: unknown }).r2ObjectKey)
  );
}
const REVISION_TASK = 'Revise the existing website';

type BuildStageOutcome =
  | { kind: 'finished'; generation: Generation }
  | { kind: 'built'; designSpec: DesignSpecification; builderOutput: BuilderOutput };

export interface GenerationWorkflowDependencies {
  repository: AakaarRepository;
  toolRegistry: ToolRegistry;
  sandboxManager?: SandboxManager;
  browserController?: BrowserController;
  storage?: ObjectStorageAdapter;
  modelProvider?: ModelProvider;
  modelExecutionService?: ModelExecutionService;
  openRouterClient?: OpenRouterClient;
  developmentBudget?: DevelopmentSpendingTracker;
  budgetConfig?: Partial<GenerationBudgetConfig>;
  models?: {
    orchestrator?: LanguageModelV1;
    designer?: LanguageModelV1;
    builder?: LanguageModelV1;
    qa?: LanguageModelV1;
  };
  logger?: Logger;
}

export class GenerationWorkflowRunner {
  private readonly orchestrator = new OrchestratorAgent();
  private readonly designer = new DesignerAgent();
  private readonly builder = new BuilderAgent();
  private readonly qa = new QAAgent();
  private readonly logger: Logger;
  private readonly modelExecutionService: ModelExecutionService;
  private readonly activeBudgets = new Map<string, GenerationBudgetTracker>();

  constructor(private readonly deps: GenerationWorkflowDependencies) {
    this.logger = deps.logger ?? new ConsoleLogger('GenerationWorkflow');
    this.modelExecutionService =
      deps.modelExecutionService ??
      new ModelExecutionService({
        defaultProvider: deps.modelProvider ?? deps.openRouterClient,
        logger: this.logger,
      });
  }

  private buildAgentDeps(
    role: 'orchestrator' | 'designer' | 'builder' | 'qa',
    generationId: string,
    projectId: string,
    maxStepsOverride?: number
  ): AgentExecutionDependencies {
    return {
      model: this.deps.models?.[role],
      modelProvider: this.deps.modelProvider ?? this.deps.openRouterClient,
      modelExecutionService: this.modelExecutionService,
      budgetTracker: this.activeBudgets.get(generationId),
      toolRegistry: this.deps.toolRegistry,
      ...(maxStepsOverride !== undefined
        ? { modelConfigOverrides: { maxSteps: maxStepsOverride } }
        : {}),
      toolContext: {
        generationId,
        projectId,
        store: this.deps.repository,
        sandboxManager: this.deps.sandboxManager,
        browserController: this.deps.browserController,
        storage: this.deps.storage,
        logger: this.logger,
        onToolInvocation: async (record) => {
          await this.deps.repository.recordToolInvocation(record);
        },
      },
      logger: this.logger,
    };
  }

  private buildGovernanceTelemetry(metadata: {
    stepsUsed: number;
    toolCallCount?: number;
    retryCount?: number;
    usage?: { reasoningTokens?: number };
    estimatedCostUsd?: number;
    actualCostUsd?: number;
    remainingRequestsBudget?: number;
    remainingUsdBudget?: number;
  }) {
    return {
      sdkSteps: metadata.stepsUsed,
      ...(metadata.toolCallCount !== undefined ? { toolExecutions: metadata.toolCallCount } : {}),
      ...(metadata.retryCount !== undefined ? { retries: metadata.retryCount } : {}),
      ...(metadata.usage?.reasoningTokens !== undefined
        ? { reasoningTokens: metadata.usage.reasoningTokens }
        : {}),
      ...(metadata.estimatedCostUsd !== undefined
        ? { estimatedCostUsd: metadata.estimatedCostUsd }
        : {}),
      ...(metadata.actualCostUsd !== undefined ? { actualCostUsd: metadata.actualCostUsd } : {}),
      ...(metadata.remainingRequestsBudget !== undefined
        ? { remainingRequestsBudget: metadata.remainingRequestsBudget }
        : {}),
      ...(metadata.remainingUsdBudget !== undefined
        ? { remainingUsdBudget: metadata.remainingUsdBudget }
        : {}),
    };
  }

  async loadProjectState(generationId: string): Promise<{
    generation: Generation;
    project: Project;
    designSpec: DesignSpecification | null;
    qaReport: QAReport | null;
  }> {
    const generation = await this.deps.repository.getGeneration(generationId);
    if (!generation) throw new NotFoundError('Generation', generationId);
    const project = await this.deps.repository.getProject(generation.projectId);
    if (!project) throw new NotFoundError('Project', generation.projectId);
    const designSpec = await this.deps.repository.getDesignSpecification(generationId);
    const qaReport = await this.deps.repository.getQAReport(generationId);
    return { generation, project, designSpec, qaReport };
  }

  async planNextStep(
    generationId: string,
    hasBuild: boolean,
    goal: string,
    options?: { isRepairTriage?: boolean }
  ): Promise<OrchestratorDecision> {
    const { generation, project, designSpec, qaReport } = await this.loadProjectState(generationId);
    const updatedGen = await this.deps.repository.incrementGenerationIteration(generationId);

    if (updatedGen.iterationCount > updatedGen.maxIterations) {
      throw new AakaarError(
        'ITERATION_LIMIT_EXCEEDED',
        `Generation ${generationId} exceeded max iterations (${updatedGen.maxIterations}).`
      );
    }

    await this.deps.repository.updateGenerationStatus(generationId, 'planning');

    const result = await this.orchestrator.execute(
      {
        generationId,
        projectId: project.id,
        iteration: updatedGen.iterationCount,
        repairAttempts: updatedGen.repairAttempts,
        maxRepairAttempts: updatedGen.maxRepairAttempts,
        hasDesignSpec: Boolean(designSpec),
        hasBuild,
        lastQAReport: qaReport
          ? {
              status: qaReport.status,
              summary: qaReport.summary,
              issueCount: qaReport.issues.length,
            }
          : undefined,
        goal,
      },
      this.buildAgentDeps('orchestrator', generationId, project.id)
    );

    await this.deps.repository.recordAgentRun({
      id: result.metadata.agentRunId,
      generationId,
      dependsOn: [],
      agentId: result.metadata.agentId,
      agentRole: 'orchestrator',
      provider: result.metadata.provider,
      modelId: result.metadata.modelId,
      modelCalls: result.metadata.modelCalls,
      ...this.buildGovernanceTelemetry(result.metadata),
      isRepair: Boolean(options?.isRepairTriage),
      executionMode: result.metadata.executionMode,
      status: 'completed',
      decisionSummary: result.metadata.decisionSummary,
      inputSummary: result.metadata.inputSummary,
      outputSummary: sanitizeValue(result.output) as Record<string, unknown>,
      promptTokens: result.metadata.usage?.promptTokens,
      completionTokens: result.metadata.usage?.completionTokens,
      totalTokens: result.metadata.usage?.totalTokens,
      durationMs: result.metadata.durationMs,
      startedAt: result.metadata.startedAt,
      completedAt: result.metadata.completedAt,
    });

    return result.output;
  }

  async executeDesignerStep(
    generationId: string,
    projectId: string,
    taskDescription: string
  ): Promise<DesignSpecification> {
    await this.deps.repository.updateGenerationStatus(generationId, 'designing');
    const task = await this.deps.repository.createTask({
      generationId,
      assignedAgent: 'designer',
      title: 'Create DesignSpecification',
      description: taskDescription,
      status: 'pending',
      dependsOn: [],
      retryCount: 0,
      expectedOutput: 'DesignSpecification',
    });
    await this.deps.repository.updateTaskStatus(task.id, 'in_progress');

    const businessSpec = await this.deps.repository.getBusinessSpecification(projectId);
    const availableAssets = this.deps.storage
      ? await this.deps.storage.listObjects(`projects/${projectId}/`)
      : [];

    const result = await this.designer.execute(
      {
        generationId,
        projectId,
        taskDescription,
        businessSpec: businessSpec ?? undefined,
        availableAssets,
      },
      this.buildAgentDeps('designer', generationId, projectId, 1)
    );

    // The repository mints the id (model-chosen ids collide across generations).
    const designSpec = await this.deps.repository.saveDesignSpecification(generationId, result.output);
    await this.deps.repository.updateTaskStatus(task.id, 'completed');
    await this.deps.repository.saveTaskResult({
      taskId: task.id,
      generationId,
      agentRole: 'designer',
      success: true,
      output: result.output as unknown as Record<string, unknown>,
    });
    await this.deps.repository.recordAgentRun({
      id: result.metadata.agentRunId,
      generationId,
      taskId: task.id,
      dependsOn: task.dependsOn,
      agentId: result.metadata.agentId,
      agentRole: 'designer',
      provider: result.metadata.provider,
      modelId: result.metadata.modelId,
      modelCalls: result.metadata.modelCalls,
      ...this.buildGovernanceTelemetry(result.metadata),
      isRepair: false,
      executionMode: result.metadata.executionMode,
      status: 'completed',
      decisionSummary: result.metadata.decisionSummary,
      inputSummary: result.metadata.inputSummary,
      outputSummary: sanitizeValue(result.output) as Record<string, unknown>,
      promptTokens: result.metadata.usage?.promptTokens,
      completionTokens: result.metadata.usage?.completionTokens,
      totalTokens: result.metadata.usage?.totalTokens,
      durationMs: result.metadata.durationMs,
      startedAt: result.metadata.startedAt,
      completedAt: result.metadata.completedAt,
    });

    return designSpec;
  }

  async executeBuilderStep(
    generationId: string,
    project: Project,
    designSpec: DesignSpecification,
    taskDescription: string,
    options?: { isRepair?: boolean; repairInstructions?: string; revisionInstructions?: string }
  ): Promise<BuilderOutput> {
    const nextStatus = options?.isRepair ? 'repairing' : 'building';
    await this.deps.repository.updateGenerationStatus(generationId, nextStatus);

    if (options?.isRepair) {
      const gen = await this.deps.repository.getGeneration(generationId);
      if (!gen) throw new NotFoundError('Generation', generationId);
      if (gen.repairAttempts >= gen.maxRepairAttempts) {
        throw new AakaarError(
          'REPAIR_LIMIT_EXCEEDED',
          `Maximum repair attempts (${gen.maxRepairAttempts}) reached for generation ${generationId}.`
        );
      }
      await this.deps.repository.incrementRepairAttempts(generationId);
    }

    await this.ensureSandbox(generationId);
    if (!options?.isRepair && !options?.revisionInstructions) {
      await this.seedDesignKit(generationId, designSpec);
    }
    const stockPhotos =
      !options?.isRepair && !options?.revisionInstructions
        ? await this.findPhotosForBuild(generationId, project, designSpec)
        : [];

    const task = await this.deps.repository.createTask({
      generationId,
      assignedAgent: 'builder',
      title: options?.isRepair ? 'Repair website implementation' : 'Build website implementation',
      description: taskDescription,
      status: 'pending',
      dependsOn: [],
      retryCount: 0,
      expectedOutput: 'BuilderOutput',
    });
    await this.deps.repository.updateTaskStatus(task.id, 'in_progress');

    const result = await this.builder.execute(
      {
        generationId,
        projectId: project.id,
        taskDescription,
        businessSpec: project.businessSpec,
        designSpec,
        repairInstructions: options?.repairInstructions,
        revisionInstructions: options?.revisionInstructions,
        stockPhotos,
      },
      this.buildAgentDeps('builder', generationId, project.id)
    );

    if (result.output.previewInfo?.url) {
      await this.deps.repository.updateGenerationStatus(generationId, nextStatus, {
        previewUrl: result.output.previewInfo.url,
      });
    }

    await this.deps.repository.updateTaskStatus(task.id, 'completed');
    await this.deps.repository.saveTaskResult({
      taskId: task.id,
      generationId,
      agentRole: 'builder',
      success: result.output.buildResult.success,
      output: result.output as unknown as Record<string, unknown>,
    });
    await this.deps.repository.recordAgentRun({
      id: result.metadata.agentRunId,
      generationId,
      taskId: task.id,
      dependsOn: task.dependsOn,
      agentId: result.metadata.agentId,
      agentRole: 'builder',
      provider: result.metadata.provider,
      modelId: result.metadata.modelId,
      modelCalls: result.metadata.modelCalls,
      ...this.buildGovernanceTelemetry(result.metadata),
      isRepair: Boolean(options?.isRepair),
      executionMode: result.metadata.executionMode,
      status: 'completed',
      decisionSummary: result.metadata.decisionSummary,
      inputSummary: result.metadata.inputSummary,
      outputSummary: sanitizeValue(result.output) as Record<string, unknown>,
      promptTokens: result.metadata.usage?.promptTokens,
      completionTokens: result.metadata.usage?.completionTokens,
      totalTokens: result.metadata.usage?.totalTokens,
      durationMs: result.metadata.durationMs,
      startedAt: result.metadata.startedAt,
      completedAt: result.metadata.completedAt,
    });

    return result.output;
  }

  private async ensureSandbox(generationId: string): Promise<void> {
    const manager = this.deps.sandboxManager;
    if (!manager || manager.has(generationId)) return;
    const managed = await manager.create({
      generationId,
      networkMode: 'bridge',
      previewContainerPort: 3000,
    });
    await this.deps.repository.saveSandboxSession(managed.session);
  }

  /** Writes the chosen preset's kit files (tokens, base css/js, stand-in art) before the first build. */
  /**
   * Real stock photos when the owner uploaded no images. Never fails the build: on any
   * error the site falls back to the kit's generated art.
   */
  private async findPhotosForBuild(
    generationId: string,
    project: Project,
    designSpec: DesignSpecification
  ): Promise<StockPhoto[]> {
    try {
      const uploads = this.deps.storage ? await this.deps.storage.listObjects(`projects/${project.id}/`) : [];
      if (uploads.some((key) => IMAGE_EXTENSION.test(key)) || hasUploadedImages(project.businessSpec)) return [];
      const spec = project.businessSpec;
      const queries = designSpec.photoQueries?.length
        ? designSpec.photoQueries
        : [spec.industry, ...(spec.productsOrServices ?? []).slice(0, 3).map((p) => p.name)].filter(
            (q): q is string => Boolean(q)
          );
      const { provider, photos, errors } = await findStockPhotos(queries);
      this.logger.info('Stock photos found', { generationId, provider, count: photos.length, errors });
      const workspace = this.deps.sandboxManager?.has(generationId)
        ? this.deps.sandboxManager.get(generationId)
        : undefined;
      // Credits record kept with the site (hotlinked photos keep their licence terms).
      await workspace?.filesystem.writeFile('kit/photos.json', JSON.stringify(photos, null, 2));
      return photos;
    } catch (error) {
      this.logger.warn('Stock photo lookup failed; using generated art', {
        generationId,
        error: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  private async seedDesignKit(generationId: string, designSpec: DesignSpecification): Promise<void> {
    const preset = designSpec.stylePresetId ? getPreset(designSpec.stylePresetId) : undefined;
    const manager = this.deps.sandboxManager;
    if (!preset || !manager?.has(generationId)) return;
    const workspace = manager.get(generationId);
    const files = kitSiteFiles(applySpecColors(preset, designSpec.colorTokens), {
      sectionIds: designSpec.pageStructure.flatMap((page) =>
        page.sections.map((section) => section.kitVariant ?? '')
      ),
      // The preset has no secondary slot; expose it so the brand token is still available.
      extraVariables: { '--k-secondary': designSpec.colorTokens.secondary },
    });
    for (const [filePath, content] of Object.entries(files)) {
      await workspace.filesystem.writeFile(filePath, content);
    }
  }

  /** Revision seed: copies the parent's DesignSpecification and workspace files into this generation's sandbox. */
  private async seedRevision(generationId: string, parentGenerationId: string): Promise<DesignSpecification> {
    const { repository, sandboxManager, storage } = this.deps;
    if (!sandboxManager || !storage) {
      throw new ConfigurationError('Revisions require a sandbox manager and artifact storage.');
    }
    await repository.updateGenerationStatus(generationId, 'planning');

    const parentSpec = await repository.getDesignSpecification(parentGenerationId);
    if (!parentSpec) {
      throw new AakaarError(
        'WORKFLOW_TRANSITION_ERROR',
        `Parent generation ${parentGenerationId} has no DesignSpecification to revise.`
      );
    }
    // The repository mints the new id; parent ids are never reused.
    const designSpec = await repository.saveDesignSpecification(generationId, parentSpec);

    await this.ensureSandbox(generationId);
    const workspace = sandboxManager.get(generationId);
    const parentFiles = (await repository.listFileArtifacts(parentGenerationId)).filter(
      (a) => a.path.startsWith(WORKSPACE_PREFIX) && Boolean(a.storageKey)
    );
    if (parentFiles.length === 0) {
      throw new AakaarError(
        'WORKFLOW_TRANSITION_ERROR',
        `Parent generation ${parentGenerationId} has no stored website files to revise.`
      );
    }
    for (const file of parentFiles) {
      const bytes = await storage.getObject(file.storageKey!);
      if (!bytes) throw new NotFoundError('StoredObject', file.storageKey!);
      // ponytail: text files only (write_file is string-based); binary assets would need a byte-level sandbox write.
      await workspace.filesystem.writeFile(
        file.path.slice(WORKSPACE_PREFIX.length),
        Buffer.from(bytes).toString('utf8')
      );
    }
    return designSpec;
  }

  /** Orchestrator -> (optional) Designer -> Builder for a brand-new generation. */
  private async runInitialBuild(
    generationId: string,
    project: Project,
    designSpec: DesignSpecification | null,
    goal: string,
    step: WorkflowStepExecutor
  ): Promise<BuildStageOutcome> {
    // Stage 1: Single initial Orchestrator reasoning call
    const initialDecision = await step.do('orchestrator-plan-initial', () =>
      this.planNextStep(generationId, false, goal, { isRepairTriage: false })
    );

    if (initialDecision.decision === 'fail') {
      const generation = await step.do('mark-failed', () =>
        this.deps.repository.updateGenerationStatus(generationId, 'failed', {
          errorMessage: initialDecision.reason,
          executionStatus: 'completed',
          validationStatus: 'failed',
        })
      );
      return { kind: 'finished', generation };
    }

    if (initialDecision.decision === 'complete' && !this.deps.sandboxManager) {
      const generation = await step.do('mark-completed-early', () =>
        this.deps.repository.updateGenerationStatus(generationId, 'completed', {
          executionStatus: 'completed',
          validationStatus: 'passed',
        })
      );
      return { kind: 'finished', generation };
    }

    if (initialDecision.decision === 'delegate' && initialDecision.agent === 'builder') {
      if (!designSpec) {
        throw new AakaarError(
          'WORKFLOW_TRANSITION_ERROR',
          'Cannot delegate to Builder before a DesignSpecification exists.'
        );
      }
    }

    // Stage 2: Designer executes if no DesignSpecification exists (or Orchestrator delegated to Designer)
    let spec = designSpec;
    if (!spec || (initialDecision.decision === 'delegate' && initialDecision.agent === 'designer')) {
      spec = await step.do('execute-designer', () =>
        this.executeDesignerStep(
          generationId,
          project.id,
          initialDecision.agent === 'designer' && initialDecision.task
            ? initialDecision.task
            : 'Create the DesignSpecification'
        )
      );
    }

    if (!spec) {
      throw new AakaarError(
        'WORKFLOW_TRANSITION_ERROR',
        'Cannot proceed to Builder before a DesignSpecification is persisted.'
      );
    }

    // Stage 3: Deterministic transition to Builder
    const builderOutput = await step.do('execute-builder', () =>
      this.executeBuilderStep(
        generationId,
        project,
        spec!,
        initialDecision.agent === 'builder' && initialDecision.task
          ? initialDecision.task
          : 'Implement and build the website'
      )
    );
    return { kind: 'built', designSpec: spec, builderOutput };
  }

  /** Revision path: no Orchestrator or Designer; the parent's spec and files are reused and the Builder edits them. */
  private async runRevisionBuild(
    generationId: string,
    project: Project,
    revision: GenerationRevisionPayload,
    step: WorkflowStepExecutor
  ): Promise<BuildStageOutcome> {
    const designSpec = await step.do('seed-revision', () =>
      this.seedRevision(generationId, revision.parentGenerationId)
    );
    const builderOutput = await step.do('execute-builder', () =>
      this.executeBuilderStep(generationId, project, designSpec, REVISION_TASK, {
        revisionInstructions: revision.instructions,
      })
    );
    return { kind: 'built', designSpec, builderOutput };
  }

  async executeQAStep(
    generationId: string,
    project: Project,
    taskDescription: string,
    previewUrl?: string,
    designSpec?: DesignSpecification | null,
    contextReports?: {
      designComplianceReport?: DesignComplianceReport | null;
      buildValidationReport?: BuildValidationReport | null;
      isRepair?: boolean;
      initialQaOutcome?: QAReport['status'];
    }
  ): Promise<{ qaReport: QAReport; browserEvidence: QAReport | null }> {
    await this.deps.repository.updateGenerationStatus(generationId, 'testing');
    const task = await this.deps.repository.createTask({
      generationId,
      assignedAgent: 'qa',
      title: 'Verify generated website with Playwright',
      description: taskDescription,
      status: 'pending',
      dependsOn: [],
      retryCount: 0,
      expectedOutput: 'QAReport',
    });
    await this.deps.repository.updateTaskStatus(task.id, 'in_progress');

    let browserEvidence: QAReport | null = null;
    if (previewUrl && this.deps.browserController?.runFullBrowserQA) {
      const screenshotDir = path.join(os.tmpdir(), 'aakaar-qa-screenshots', generationId);
      browserEvidence = await this.deps.browserController.runFullBrowserQA(previewUrl, {
        routes: designSpec?.pageStructure.map((p) => p.route),
        screenshotDir,
      });
    }

    const result = await this.qa.execute(
      {
        generationId,
        projectId: project.id,
        taskDescription,
        previewUrl,
        requirementsSummary: `${project.businessSpec.businessName}: ${project.businessSpec.description}`,
        ...(browserEvidence
          ? { browserEvidence: browserEvidence as unknown as Record<string, unknown> }
          : {}),
        ...(contextReports?.buildValidationReport
          ? {
              buildValidationSummary: contextReports.buildValidationReport as unknown as Record<
                string,
                unknown
              >,
            }
          : {}),
        ...(contextReports?.designComplianceReport
          ? {
              designComplianceSummary: contextReports.designComplianceReport as unknown as Record<
                string,
                unknown
              >,
            }
          : {}),
      },
      this.buildAgentDeps('qa', generationId, project.id, 1)
    );

    const combinedStatus: QAReport['status'] = browserEvidence
      ? browserEvidence.status === 'failed' || result.output.status === 'failed'
        ? 'failed'
        : result.output.status
      : result.output.status;

    const finalQaReport: QAReport = browserEvidence
      ? {
          ...browserEvidence,
          summary: browserEvidence.summary,
          agentSummary: result.output.summary,
          initialQaOutcome: contextReports?.initialQaOutcome ?? combinedStatus,
          ...(contextReports?.isRepair
            ? {
                postRepairQaOutcome: combinedStatus,
                originalFailuresResolved: combinedStatus === 'passed',
              }
            : {}),
          issues: [
            ...browserEvidence.issues,
            ...result.output.issues.filter(
              (ri) => !browserEvidence.issues.some((bi) => bi.description === ri.description)
            ),
          ],
          status: combinedStatus,
        }
      : {
          ...result.output,
          initialQaOutcome: contextReports?.initialQaOutcome ?? result.output.status,
          ...(contextReports?.isRepair
            ? {
                postRepairQaOutcome: result.output.status,
                originalFailuresResolved: result.output.status === 'passed',
              }
            : {}),
        };

    await this.deps.repository.saveQAReport(generationId, finalQaReport);
    await this.deps.repository.updateTaskStatus(task.id, 'completed');
    await this.deps.repository.saveTaskResult({
      taskId: task.id,
      generationId,
      agentRole: 'qa',
      success: finalQaReport.status === 'passed',
      output: finalQaReport as unknown as Record<string, unknown>,
    });
    await this.deps.repository.recordAgentRun({
      id: result.metadata.agentRunId,
      generationId,
      taskId: task.id,
      dependsOn: task.dependsOn,
      agentId: result.metadata.agentId,
      agentRole: 'qa',
      provider: result.metadata.provider,
      modelId: result.metadata.modelId,
      modelCalls: result.metadata.modelCalls,
      ...this.buildGovernanceTelemetry(result.metadata),
      isRepair: Boolean(contextReports?.isRepair),
      executionMode: result.metadata.executionMode,
      status: 'completed',
      decisionSummary: finalQaReport.summary,
      inputSummary: result.metadata.inputSummary,
      outputSummary: sanitizeValue(finalQaReport) as Record<string, unknown>,
      promptTokens: result.metadata.usage?.promptTokens,
      completionTokens: result.metadata.usage?.completionTokens,
      totalTokens: result.metadata.usage?.totalTokens,
      durationMs: result.metadata.durationMs,
      startedAt: result.metadata.startedAt,
      completedAt: result.metadata.completedAt,
    });

    return { qaReport: finalQaReport, browserEvidence };
  }

  private async runBuildAndComplianceValidation(
    generationId: string,
    designSpec: DesignSpecification,
    builderOutput: BuilderOutput | null,
    businessSpec?: Project['businessSpec']
  ): Promise<{
    designComplianceReport: DesignComplianceReport | null;
    buildValidationReport: BuildValidationReport | null;
  }> {
    if (!this.deps.sandboxManager || !this.deps.sandboxManager.has(generationId)) {
      return { designComplianceReport: null, buildValidationReport: null };
    }
    const managed = this.deps.sandboxManager.get(generationId);
    const designComplianceReport = await validateDesignCompliance(
      managed.session.workspacePath,
      designSpec,
      builderOutput ?? undefined,
      businessSpec
    );
    const buildValidationReport = await managed.build.validateProjectBuild(
      managed.session,
      managed.session.workspacePath
    );
    return { designComplianceReport, buildValidationReport };
  }

  private formatValidationFailures(
    compliance: DesignComplianceReport | null,
    buildVal: BuildValidationReport | null,
    qaReport: QAReport | null
  ): string[] {
    const failures: string[] = [];
    if (compliance && compliance.overallStatus === 'failed') {
      for (const v of compliance.violations.filter((x) => x.severity === 'critical' || x.severity === 'high')) {
        failures.push(`[DesignCompliance:${v.category}] ${v.description}`);
      }
    }
    if (buildVal && !buildVal.passed) {
      for (const err of buildVal.errors) {
        failures.push(`[BuildValidation] ${err}`);
      }
    }
    if (qaReport && qaReport.status !== 'passed') {
      for (const issue of qaReport.issues.filter((i) => i.severity === 'critical' || i.severity === 'high')) {
        failures.push(`[BrowserQA:${issue.category}] ${issue.description}`);
      }
      if (failures.length === 0) {
        failures.push(`[BrowserQA] ${qaReport.summary}`);
      }
    }
    return failures;
  }

  async run(
    payload: GenerationWorkflowPayload,
    step: WorkflowStepExecutor = new LocalWorkflowStepExecutor(this.logger)
  ): Promise<Generation> {
    const goal = payload.goal ?? 'Design, build, and QA-verify a bespoke website for the business.';
    let hasBuild = false;
    let lastBuilderOutput: BuilderOutput | null = null;
    let lastDesignCompliance: DesignComplianceReport | null = null;
    let lastBuildValidation: BuildValidationReport | null = null;
    let lastBrowserEvidence: QAReport | null = null;
    const budgetTracker = new GenerationBudgetTracker({
      enforceInSimulation: false,
      ...this.deps.budgetConfig,
      generationId: payload.generationId,
      developmentBudget: this.deps.developmentBudget ?? this.deps.budgetConfig?.developmentBudget,
    });
    this.activeBudgets.set(payload.generationId, budgetTracker);

    try {
      const initial = await step.do('load-project-state', () =>
        this.loadProjectState(payload.generationId)
      );
      await this.deps.repository.updateGenerationStatus(payload.generationId, initial.generation.status, {
        executionStatus: 'running',
        validationStatus: 'pending',
      });

      const built = payload.revision
        ? await this.runRevisionBuild(payload.generationId, initial.project, payload.revision, step)
        : await this.runInitialBuild(
            payload.generationId,
            initial.project,
            initial.designSpec,
            goal,
            step
          );
      if (built.kind === 'finished') {
        return built.generation;
      }
      const designSpec = built.designSpec;
      lastBuilderOutput = built.builderOutput;
      hasBuild = true;
      const initialValidation = await this.runBuildAndComplianceValidation(
        payload.generationId,
        designSpec,
        lastBuilderOutput,
        initial.project.businessSpec
      );
      lastDesignCompliance = initialValidation.designComplianceReport;
      lastBuildValidation = initialValidation.buildValidationReport;

      // Stage 4: Deterministic transition to QA (Browser Evidence -> QA Agent evaluation)
      const genBeforeQa = await this.deps.repository.getGeneration(payload.generationId);
      const qaStepRes = await step.do('execute-qa', () =>
        this.executeQAStep(
          payload.generationId,
          initial.project,
          'Verify the generated website with Playwright and evaluate compliance',
          lastBuilderOutput?.previewInfo?.url ?? genBeforeQa?.previewUrl,
          designSpec,
          {
            designComplianceReport: lastDesignCompliance,
            buildValidationReport: lastBuildValidation,
            isRepair: false,
          }
        )
      );
      lastBrowserEvidence = qaStepRes.browserEvidence;
      let latestQaReport = qaStepRes.qaReport;
      const initialQaOutcome = latestQaReport.status;

      // Stage 5: Acceptance Gate & Repair Loop (Orchestrator triage only when failures exist)
      while (true) {
        const blockingFailures = this.formatValidationFailures(
          lastDesignCompliance,
          lastBuildValidation,
          latestQaReport
        );

        if (blockingFailures.length === 0) {
          return await step.do('mark-completed', async () => {
            const gen = await this.deps.repository.getGeneration(payload.generationId);
            if (gen && gen.status !== 'completed') {
              return this.deps.repository.updateGenerationStatus(payload.generationId, 'completed', {
                previewUrl: lastBuilderOutput?.previewInfo?.url ?? gen.previewUrl,
                executionStatus: 'completed',
                validationStatus: 'passed',
              });
            }
            return gen!;
          });
        }

        const currentGen = await this.deps.repository.getGeneration(payload.generationId);
        if (!currentGen) throw new NotFoundError('Generation', payload.generationId);

        // Out of time for another repair: keep the working site (it built) and report what's open,
        // rather than being killed mid-repair and losing everything.
        if (payload.deadlineAt && Date.now() + REPAIR_TIME_BUDGET_MS > payload.deadlineAt) {
          return await step.do('mark-completed-with-issues', () =>
            this.deps.repository.updateGenerationStatus(payload.generationId, 'completed', {
              previewUrl: lastBuilderOutput?.previewInfo?.url ?? currentGen.previewUrl,
              errorMessage: `Completed with open issues (time limit reached before repair): ${blockingFailures.join('; ')}`,
              executionStatus: 'completed',
              validationStatus: 'failed',
            })
          );
        }

        if (currentGen.repairAttempts >= currentGen.maxRepairAttempts) {
          return await step.do('mark-validation-failed', () =>
            this.deps.repository.updateGenerationStatus(payload.generationId, 'failed', {
              errorMessage: `Maximum repair attempts (${currentGen.maxRepairAttempts}) reached. Validation gate failed: ${blockingFailures.join('; ')}`,
              executionStatus: 'completed',
              validationStatus: 'failed',
            })
          );
        }

        // Deterministic repair routing: blockingFailures are already known from validation/QA,
        // so we route directly to Builder without spending an extra Orchestrator LLM call.
        const repairInstructions = blockingFailures.join('\n');

        const workspaceForRepair =
          this.deps.sandboxManager && this.deps.sandboxManager.has(payload.generationId)
            ? this.deps.sandboxManager.get(payload.generationId).session.workspacePath
            : undefined;
        const hashesBeforeRepair = workspaceForRepair
          ? await snapshotWorkspaceHashes(workspaceForRepair)
          : null;

        lastBuilderOutput = await step.do(
          `execute-repair-${currentGen.repairAttempts + 1}`,
          () =>
            this.executeBuilderStep(
              payload.generationId,
              initial.project,
              designSpec,
              'Repair issues identified by validation and QA',
              { isRepair: true, repairInstructions }
            )
        );

        if (workspaceForRepair && hashesBeforeRepair) {
          const hashesAfterRepair = await snapshotWorkspaceHashes(workspaceForRepair);
          const diff = diffWorkspaceHashes(hashesBeforeRepair, hashesAfterRepair);
          this.logger.info('Repair workspace file diff', {
            generationId: payload.generationId,
            repairAttempt: currentGen.repairAttempts + 1,
            created: diff.created,
            modified: diff.modified,
            deleted: diff.deleted,
          });
          if (
            diff.created.length === 0 &&
            diff.modified.length === 0 &&
            diff.deleted.length === 0
          ) {
            return await step.do('mark-noop-repair-failed', () =>
              this.deps.repository.updateGenerationStatus(payload.generationId, 'failed', {
                errorMessage: `No-op repair rejected: Builder changed 0 files for failures: ${blockingFailures.join('; ')}`,
                executionStatus: 'completed',
                validationStatus: 'failed',
              })
            );
          }
        }

        const revalidated = await this.runBuildAndComplianceValidation(
          payload.generationId,
          designSpec,
          lastBuilderOutput,
          initial.project.businessSpec
        );
        lastDesignCompliance = revalidated.designComplianceReport;
        lastBuildValidation = revalidated.buildValidationReport;

        const genAfterRepair = await this.deps.repository.getGeneration(payload.generationId);
        const repairQaRes = await step.do(
          `execute-qa-after-repair-${currentGen.repairAttempts + 1}`,
          () =>
            this.executeQAStep(
              payload.generationId,
              initial.project,
              'Re-verify website after repair',
              lastBuilderOutput?.previewInfo?.url ?? genAfterRepair?.previewUrl,
              designSpec,
              {
                designComplianceReport: lastDesignCompliance,
                buildValidationReport: lastBuildValidation,
                isRepair: true,
                initialQaOutcome,
              }
            )
        );
        lastBrowserEvidence = repairQaRes.browserEvidence;
        latestQaReport = repairQaRes.qaReport;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error('Generation workflow failed', {
        generationId: payload.generationId,
        error: message,
      });
      const current = await this.deps.repository.getGeneration(payload.generationId);
      if (current && current.status !== 'completed' && current.status !== 'failed') {
        return await this.deps.repository.updateGenerationStatus(payload.generationId, 'failed', {
          errorMessage: message,
        });
      }
      throw error;
    } finally {
      this.activeBudgets.delete(payload.generationId);
      const finalGen = await this.deps.repository.getGeneration(payload.generationId);
      const workspaceRoot =
        this.deps.sandboxManager && this.deps.sandboxManager.has(payload.generationId)
          ? this.deps.sandboxManager.get(payload.generationId).session.workspacePath
          : undefined;

      if (this.deps.storage && finalGen) {
        try {
          const persistence = new ArtifactPersistenceService(this.deps.storage, this.deps.repository);
          const designSpec = await this.deps.repository.getDesignSpecification(payload.generationId);
          const qaReport = await this.deps.repository.getQAReport(payload.generationId);
          const buildRes =
            this.deps.sandboxManager && this.deps.sandboxManager.has(payload.generationId)
              ? this.deps.sandboxManager.get(payload.generationId).build.getLastBuildResult()
              : null;
          const buildLogs = buildRes
            ? [
                `exitCode: ${buildRes.exitCode}`,
                `durationMs: ${buildRes.durationMs}`,
                buildRes.stdout ? `--- stdout ---\n${buildRes.stdout}` : '',
                buildRes.stderr ? `--- stderr ---\n${buildRes.stderr}` : '',
              ]
                .filter(Boolean)
                .join('\n')
            : undefined;

          await persistence.persistGenerationArtifacts({
            generation: finalGen,
            workspaceRoot,
            designSpec,
            builderOutput: lastBuilderOutput,
            designComplianceReport: lastDesignCompliance,
            buildValidationReport: lastBuildValidation,
            buildLogs,
            browserEvidence: lastBrowserEvidence,
            qaReport,
            screenshotPaths: qaReport?.screenshots,
          });
        } catch (persistErr) {
          this.logger.error('Failed to persist generation artifacts', {
            generationId: payload.generationId,
            error: persistErr instanceof Error ? persistErr.message : String(persistErr),
          });
        }
      }

      const shouldRetain =
        payload.retainSandboxOnSuccess !== false && finalGen?.status === 'completed';

      if (this.deps.sandboxManager && this.deps.sandboxManager.has(payload.generationId)) {
        if (shouldRetain) {
          this.logger.info('Retaining sandbox for inspection', {
            generationId: payload.generationId,
            workspaceRoot,
          });
        } else {
          try {
            await this.deps.sandboxManager.destroy(payload.generationId);
            await this.deps.repository.updateSandboxSessionStatus(
              payload.generationId,
              'destroyed',
              new Date().toISOString()
            );
          } catch (cleanupErr) {
            this.logger.error('Failed to destroy sandbox during cleanup', {
              generationId: payload.generationId,
              error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
            });
          }
        }
      }
    }
  }
}

/**
 * Cloudflare Workflows Entrypoint definition for production deployment.
 * In Cloudflare Workers, `env` provides bindings (DATABASE_URL, OPENROUTER_API_KEY,
 * and a hosted SandboxService URL). Workers never run generated code locally.
 */
export interface CloudflareWorkflowEnv {
  DATABASE_URL: string;
  OPENROUTER_API_KEY: string;
}

export interface CloudflareWorkflowStepLike {
  do<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

async function snapshotWorkspaceHashes(
  rootDir: string,
  currentDir = rootDir,
  acc = new Map<string, string>()
): Promise<Map<string, string>> {
  let entries;
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await snapshotWorkspaceHashes(rootDir, full, acc);
    } else if (entry.isFile()) {
      const buf = await fs.readFile(full);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      acc.set(rel, createHash('sha256').update(buf).digest('hex'));
    }
  }
  return acc;
}

function diffWorkspaceHashes(
  before: Map<string, string>,
  after: Map<string, string>
): { created: string[]; modified: string[]; deleted: string[] } {
  const created: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  for (const [file, hash] of after.entries()) {
    if (!before.has(file)) {
      created.push(file);
    } else if (before.get(file) !== hash) {
      modified.push(file);
    }
  }
  for (const file of before.keys()) {
    if (!after.has(file)) {
      deleted.push(file);
    }
  }
  return { created, modified, deleted };
}
