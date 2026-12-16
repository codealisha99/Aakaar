import type { LanguageModelV1 } from 'ai';
import {
  AakaarError,
  BuilderOutput,
  ConsoleLogger,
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
import type { OpenRouterClient } from '@aakaar/ai';
import type { AakaarRepository } from '@aakaar/database';
import type { SandboxManager } from '@aakaar/sandbox';
import type { BrowserController, ToolRegistry } from '@aakaar/tools';
import { ArtifactPersistenceService } from './artifact-persistence.js';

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

export interface GenerationWorkflowPayload {
  generationId: string;
  projectId: string;
  goal?: string;
  retainSandboxOnSuccess?: boolean;
}

export interface GenerationWorkflowDependencies {
  repository: AakaarRepository;
  toolRegistry: ToolRegistry;
  sandboxManager?: SandboxManager;
  browserController?: BrowserController;
  storage?: ObjectStorageAdapter;
  openRouterClient?: OpenRouterClient;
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

  constructor(private readonly deps: GenerationWorkflowDependencies) {
    this.logger = deps.logger ?? new ConsoleLogger('GenerationWorkflow');
  }

  private buildAgentDeps(
    role: 'orchestrator' | 'designer' | 'builder' | 'qa',
    generationId: string,
    projectId: string
  ): AgentExecutionDependencies {
    return {
      model: this.deps.models?.[role],
      openRouterClient: this.deps.openRouterClient,
      toolRegistry: this.deps.toolRegistry,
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
    goal: string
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
      modelId: result.metadata.modelId,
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

    const result = await this.designer.execute(
      { generationId, projectId, taskDescription },
      this.buildAgentDeps('designer', generationId, projectId)
    );

    await this.deps.repository.saveDesignSpecification(generationId, result.output);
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
      modelId: result.metadata.modelId,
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

  async executeBuilderStep(
    generationId: string,
    project: Project,
    designSpec: DesignSpecification,
    taskDescription: string,
    options?: { isRepair?: boolean; repairInstructions?: string }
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

    if (this.deps.sandboxManager && !this.deps.sandboxManager.has(generationId)) {
      const managed = await this.deps.sandboxManager.create({
        generationId,
        networkMode: 'bridge',
        previewContainerPort: 3000,
      });
      await this.deps.repository.saveSandboxSession(managed.session);
    }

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
      modelId: result.metadata.modelId,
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

  async executeQAStep(
    generationId: string,
    project: Project,
    taskDescription: string,
    previewUrl?: string
  ): Promise<QAReport> {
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

    const result = await this.qa.execute(
      {
        generationId,
        projectId: project.id,
        taskDescription,
        previewUrl,
        requirementsSummary: `${project.businessSpec.businessName}: ${project.businessSpec.description}`,
      },
      this.buildAgentDeps('qa', generationId, project.id)
    );

    await this.deps.repository.saveQAReport(generationId, result.output);
    await this.deps.repository.updateTaskStatus(task.id, 'completed');
    await this.deps.repository.saveTaskResult({
      taskId: task.id,
      generationId,
      agentRole: 'qa',
      success: result.output.status === 'passed',
      output: result.output as unknown as Record<string, unknown>,
    });
    await this.deps.repository.recordAgentRun({
      id: result.metadata.agentRunId,
      generationId,
      taskId: task.id,
      dependsOn: task.dependsOn,
      agentId: result.metadata.agentId,
      agentRole: 'qa',
      modelId: result.metadata.modelId,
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

  async run(
    payload: GenerationWorkflowPayload,
    step: WorkflowStepExecutor = new LocalWorkflowStepExecutor(this.logger)
  ): Promise<Generation> {
    const goal = payload.goal ?? 'Design, build, and QA-verify a bespoke website for the business.';
    let hasBuild = false;
    let lastBuilderOutput: BuilderOutput | null = null;

    try {
      const initial = await step.do('load-project-state', () =>
        this.loadProjectState(payload.generationId)
      );

      while (true) {
        const currentGen = await this.deps.repository.getGeneration(payload.generationId);
        if (!currentGen) throw new NotFoundError('Generation', payload.generationId);
        if (currentGen.status === 'completed' || currentGen.status === 'failed') {
          return currentGen;
        }

        const decision = await step.do(
          `orchestrator-plan-${currentGen.iterationCount + 1}`,
          () => this.planNextStep(payload.generationId, hasBuild, goal)
        );

        if (decision.decision === 'complete') {
          return await step.do('mark-completed', async () => {
            const gen = await this.deps.repository.getGeneration(payload.generationId);
            if (gen && gen.status !== 'completed') {
              return this.deps.repository.updateGenerationStatus(payload.generationId, 'completed', {
                previewUrl: lastBuilderOutput?.previewInfo?.url ?? gen.previewUrl,
              });
            }
            return gen!;
          });
        }

        if (decision.decision === 'fail') {
          return await step.do('mark-failed', async () => {
            const gen = await this.deps.repository.getGeneration(payload.generationId);
            if (gen && gen.status !== 'failed') {
              return this.deps.repository.updateGenerationStatus(payload.generationId, 'failed', {
                errorMessage: decision.reason,
              });
            }
            return gen!;
          });
        }

        if (decision.decision === 'delegate') {
          if (decision.agent === 'designer') {
            await step.do('execute-designer', () =>
              this.executeDesignerStep(
                payload.generationId,
                initial.project.id,
                decision.task ?? 'Create the DesignSpecification'
              )
            );
          } else if (decision.agent === 'builder') {
            const designSpec = await this.deps.repository.getDesignSpecification(payload.generationId);
            if (!designSpec) {
              throw new AakaarError(
                'WORKFLOW_TRANSITION_ERROR',
                'Cannot delegate to Builder before a DesignSpecification exists.'
              );
            }
            lastBuilderOutput = await step.do('execute-builder', () =>
              this.executeBuilderStep(
                payload.generationId,
                initial.project,
                designSpec,
                decision.task ?? 'Implement and build the website'
              )
            );
            hasBuild = true;
          } else if (decision.agent === 'qa') {
            if (!hasBuild) {
              throw new AakaarError(
                'WORKFLOW_TRANSITION_ERROR',
                'Cannot delegate to QA before Builder has produced a build.'
              );
            }
            await step.do('execute-qa', () =>
              this.executeQAStep(
                payload.generationId,
                initial.project,
                decision.task ?? 'Verify the generated website',
                lastBuilderOutput?.previewInfo?.url
              )
            );
          }
          continue;
        }

        if (decision.decision === 'request_repair') {
          const designSpec = await this.deps.repository.getDesignSpecification(payload.generationId);
          if (!designSpec) {
            throw new AakaarError(
              'WORKFLOW_TRANSITION_ERROR',
              'Cannot request repair before a DesignSpecification exists.'
            );
          }
          const qaReport = await this.deps.repository.getQAReport(payload.generationId);
          const repairInstructions = [
            decision.reason,
            qaReport ? `QA Issues: ${JSON.stringify(qaReport.issues)}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          lastBuilderOutput = await step.do(
            `execute-repair-${currentGen.repairAttempts + 1}`,
            () =>
              this.executeBuilderStep(
                payload.generationId,
                initial.project,
                designSpec,
                decision.task ?? 'Repair issues identified by QA',
                { isRepair: true, repairInstructions }
              )
          );
          hasBuild = true;
        }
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
            buildLogs,
            qaReport,
          });
        } catch (persistErr) {
          this.logger.error('Failed to persist generation artifacts', {
            generationId: payload.generationId,
            error: persistErr instanceof Error ? persistErr.message : String(persistErr),
          });
        }
      }

      const shouldRetain =
        Boolean(payload.retainSandboxOnSuccess) && finalGen?.status === 'completed';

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
