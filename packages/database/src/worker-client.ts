const randomUUID = (): string => globalThis.crypto.randomUUID();
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  AgentRun,
  ALLOWED_GENERATION_TRANSITIONS,
  ALLOWED_TASK_TRANSITIONS,
  BusinessSpecification,
  ConfigurationError,
  DesignSpecification,
  ExecutionStatus,
  FileArtifact,
  Generation,
  GenerationStatus,
  NotFoundError,
  Project,
  QAReport,
  SandboxSession,
  SandboxStatus,
  Task,
  TaskResult,
  TaskStatus,
  ToolInvocationRecord,
  ValidationError,
  ValidationStatus,
  WorkflowTransitionRecord,
  WorkflowTransitionError,
} from '@aakaar/shared';
import type { ProjectStateStore } from '@aakaar/tools';
import * as schema from './schema/index.js';

export function createNeonDb(
  databaseUrl = typeof process !== 'undefined' ? process.env.DATABASE_URL : undefined
) {
  if (!databaseUrl) {
    throw new ConfigurationError(
      'DATABASE_URL is not configured. Provide a Neon PostgreSQL connection string.'
    );
  }
  const sql = neon(databaseUrl);
  return drizzle(sql, { schema });
}

export type NeonDb = ReturnType<typeof createNeonDb>;

type GenerationRow = typeof schema.generations.$inferSelect;

function rowToProject(row: typeof schema.projects.$inferSelect): Project {
  return {
    id: row.id,
    ...(row.userId !== null ? { userId: row.userId } : {}),
    name: row.name,
    businessSpec: row.businessSpec,
    currentGenerationId: row.currentGenerationId ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function rowToGeneration(row: GenerationRow): Generation {
  return {
    id: row.id,
    projectId: row.projectId,
    ...(row.userId !== null ? { userId: row.userId } : {}),
    goal: row.goal ?? undefined,
    parentGenerationId: row.parentGenerationId ?? undefined,
    revisionRequest: row.revisionRequest ?? undefined,
    status: row.status as GenerationStatus,
    executionStatus: (row.executionStatus as ExecutionStatus) ?? 'pending',
    validationStatus: (row.validationStatus as ValidationStatus) ?? 'pending',
    currentPhase: row.currentPhase ?? undefined,
    repairAttempts: row.repairAttempts,
    maxRepairAttempts: row.maxRepairAttempts,
    iterationCount: row.iterationCount,
    maxIterations: row.maxIterations,
    previewUrl: row.previewUrl ?? undefined,
    errorMessage: row.errorMessage ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    completedAt: row.completedAt?.toISOString(),
  };
}

/** Artifact row for a manual version; the repository mints `id` and stamps `generationId`. */
export type ManualVersionArtifact = Omit<FileArtifact, 'id' | 'createdAt' | 'updatedAt' | 'generationId'>;

export interface ManualVersionInput {
  /** Caller-minted, so the storage copy can use the same generation id before rows are written. */
  id: string;
  parent: Generation;
  revisionRequest: string;
  designSpec: DesignSpecification | null;
  artifacts: ManualVersionArtifact[];
}

export interface AakaarRepository extends ProjectStateStore {
  createProject(input: { id?: string; userId?: string | null; claimTokenHash?: string; name: string; businessSpec: BusinessSpecification }): Promise<Project>;
  updateProjectBusinessSpec?(projectId: string, partial: Partial<BusinessSpecification>): Promise<Project>;
  createGeneration(input: {
    id?: string;
    projectId: string;
    userId?: string | null;
    goal?: string;
    parentGenerationId?: string | null;
    revisionRequest?: string | null;
    maxRepairAttempts?: number;
    maxIterations?: number;
  }): Promise<Generation>;
  listGenerations(): Promise<Generation[]>;
  listProjectGenerations(projectId: string): Promise<Generation[]>;
  /** Sites owned by an account, most recently changed first. */
  listUserProjects(userId: string): Promise<Project[]>;
  /** Every build an account owns, oldest first. */
  listUserGenerations(userId: string): Promise<Generation[]>;
  /** Gives an unowned site (and its builds) to an account. False if it is missing or already owned. */
  /** Gives an unowned project to `userId` only when `claimTokenHash` matches the one minted with it. */
  claimProject(projectId: string, userId: string, claimTokenHash: string): Promise<boolean>;
  setProjectCurrentGeneration(projectId: string, generationId: string): Promise<Project>;
  /**
   * Creates a version that is already `completed` (a direct manual edit, no workflow run).
   * Bypasses the status transition guard on purpose; the caller must have copied the bytes already.
   * Also sets the project's current version.
   */
  createManualVersion(input: ManualVersionInput): Promise<Generation>;
  incrementGenerationIteration(generationId: string): Promise<Generation>;
  incrementRepairAttempts(generationId: string): Promise<Generation>;
  updateTaskStatus(taskId: string, status: TaskStatus): Promise<Task>;
  saveTaskResult(result: Omit<TaskResult, 'id' | 'createdAt'>): Promise<TaskResult>;
  recordAgentRun(run: Omit<AgentRun, 'id'> & { id?: string }): Promise<AgentRun>;
  listAgentRuns(generationId: string): Promise<AgentRun[]>;
  recordToolInvocation(invocation: ToolInvocationRecord): Promise<ToolInvocationRecord>;
  listToolInvocations(generationId: string): Promise<ToolInvocationRecord[]>;
  recordWorkflowTransition(
    transition: Omit<WorkflowTransitionRecord, 'id'>
  ): Promise<WorkflowTransitionRecord>;
  listWorkflowTransitions(generationId: string): Promise<WorkflowTransitionRecord[]>;
  saveSandboxSession(session: SandboxSession): Promise<SandboxSession>;
  getSandboxSession(generationId: string): Promise<SandboxSession | null>;
  updateSandboxSessionStatus(
    generationId: string,
    status: SandboxStatus,
    destroyedAt?: string
  ): Promise<void>;
  saveFileArtifact(artifact: Omit<FileArtifact, 'id' | 'createdAt' | 'updatedAt'>): Promise<FileArtifact>;
  listFileArtifacts(generationId: string): Promise<FileArtifact[]>;
}

export function assertValidGenerationTransition(from: GenerationStatus, to: GenerationStatus): void {
  if (from === to) return;
  const allowed = ALLOWED_GENERATION_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new WorkflowTransitionError(from, to, { entity: 'Generation' });
  }
}

export function assertValidTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (from === to) return;
  const allowed = ALLOWED_TASK_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new WorkflowTransitionError(from, to, { entity: 'Task' });
  }
}

export class InMemoryAakaarRepository implements AakaarRepository {
  protected readonly projects = new Map<string, Project>();
  protected readonly generations = new Map<string, Generation>();
  protected readonly tasks = new Map<string, Task>();
  protected readonly taskResults = new Map<string, TaskResult>();
  protected readonly agentRuns = new Map<string, AgentRun>();
  protected readonly toolInvocations = new Map<string, ToolInvocationRecord>();
  protected readonly workflowTransitions = new Map<string, WorkflowTransitionRecord>();
  protected readonly designSpecs = new Map<string, DesignSpecification>();
  protected readonly qaReports = new Map<string, QAReport>();
  protected readonly sandboxSessions = new Map<string, SandboxSession>();
  protected readonly fileArtifacts = new Map<string, FileArtifact>();
  // ponytail: kept apart from Project so it never reaches API responses; the on-disk dev store does not persist it.
  protected readonly claimTokenHashes = new Map<string, string>();

  protected onMutate(): void {}

  async createProject(input: { id?: string; userId?: string | null; claimTokenHash?: string; name: string; businessSpec: BusinessSpecification }): Promise<Project> {
    const now = new Date().toISOString();
    const project: Project = {
      id: input.id ?? `proj_${randomUUID().slice(0, 8)}`,
      ...(input.userId !== undefined ? { userId: input.userId } : {}),
      name: input.name,
      businessSpec: input.businessSpec,
      createdAt: now,
      updatedAt: now,
    };
    this.projects.set(project.id, project);
    if (input.claimTokenHash) this.claimTokenHashes.set(project.id, input.claimTokenHash);
    return project;
  }

  async getProject(projectId: string): Promise<Project | null> {
    return this.projects.get(projectId) ?? null;
  }

  async getBusinessSpecification(projectId: string): Promise<BusinessSpecification | null> {
    return this.projects.get(projectId)?.businessSpec ?? null;
  }

  async updateProjectBusinessSpec(
    projectId: string,
    partial: Partial<BusinessSpecification>
  ): Promise<Project> {
    const existing = this.projects.get(projectId);
    if (!existing) throw new NotFoundError('Project', projectId);
    const updated: Project = {
      ...existing,
      businessSpec: {
        ...existing.businessSpec,
        ...partial,
        ...(partial.contactInfo
          ? { contactInfo: { ...existing.businessSpec.contactInfo, ...partial.contactInfo } }
          : {}),
      },
      updatedAt: new Date().toISOString(),
    };
    this.projects.set(projectId, updated);
    this.onMutate();
    return updated;
  }

  async createGeneration(input: {
    id?: string;
    projectId: string;
    userId?: string | null;
    goal?: string;
    parentGenerationId?: string | null;
    revisionRequest?: string | null;
    maxRepairAttempts?: number;
    maxIterations?: number;
  }): Promise<Generation> {
    const project = this.projects.get(input.projectId);
    const effectiveUserId = resolveConsistentGenerationUserId(project?.userId, input.userId);
    const now = new Date().toISOString();
    const gen: Generation = {
      id: input.id ?? `gen_${randomUUID().slice(0, 8)}`,
      projectId: input.projectId,
      ...(effectiveUserId !== undefined ? { userId: effectiveUserId } : {}),
      ...(input.goal !== undefined ? { goal: input.goal } : {}),
      ...(input.parentGenerationId ? { parentGenerationId: input.parentGenerationId } : {}),
      ...(input.revisionRequest ? { revisionRequest: input.revisionRequest } : {}),
      status: 'pending',
      executionStatus: 'pending',
      validationStatus: 'pending',
      repairAttempts: 0,
      maxRepairAttempts: input.maxRepairAttempts ?? 2,
      iterationCount: 0,
      maxIterations: input.maxIterations ?? 12,
      createdAt: now,
      updatedAt: now,
    };
    this.generations.set(gen.id, gen);
    return gen;
  }

  async getGeneration(generationId: string): Promise<Generation | null> {
    return this.generations.get(generationId) ?? null;
  }

  async listGenerations(): Promise<Generation[]> {
    return Array.from(this.generations.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  async listProjectGenerations(projectId: string): Promise<Generation[]> {
    return Array.from(this.generations.values())
      .filter((g) => g.projectId === projectId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  async listUserProjects(userId: string): Promise<Project[]> {
    return Array.from(this.projects.values())
      .filter((p) => p.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listUserGenerations(userId: string): Promise<Generation[]> {
    return Array.from(this.generations.values())
      .filter((g) => g.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async claimProject(projectId: string, userId: string, claimTokenHash: string): Promise<boolean> {
    const project = this.projects.get(projectId);
    if (!project || project.userId != null) return false;
    if (this.claimTokenHashes.get(projectId) !== claimTokenHash) return false;
    this.claimTokenHashes.delete(projectId);
    this.projects.set(projectId, { ...project, userId });
    for (const gen of this.generations.values()) {
      if (gen.projectId === projectId && gen.userId == null) this.generations.set(gen.id, { ...gen, userId });
    }
    this.onMutate();
    return true;
  }

  async setProjectCurrentGeneration(projectId: string, generationId: string): Promise<Project> {
    const project = this.projects.get(projectId);
    if (!project) throw new NotFoundError('Project', projectId);
    const updated: Project = { ...project, currentGenerationId: generationId, updatedAt: new Date().toISOString() };
    this.projects.set(projectId, updated);
    this.onMutate();
    return updated;
  }

  async updateGenerationStatus(
    generationId: string,
    status: GenerationStatus,
    extra?: {
      errorMessage?: string;
      previewUrl?: string;
      executionStatus?: ExecutionStatus;
      validationStatus?: ValidationStatus;
    }
  ): Promise<Generation> {
    const existing = this.generations.get(generationId);
    if (!existing) throw new NotFoundError('Generation', generationId);
    assertValidGenerationTransition(existing.status, status);

    if (existing.status !== status) {
      await this.recordWorkflowTransition({
        generationId,
        fromStatus: existing.status,
        toStatus: status,
        reason: extra?.errorMessage,
        timestamp: new Date().toISOString(),
      });
    }

    const updated: Generation = {
      ...existing,
      status,
      ...(extra?.errorMessage !== undefined ? { errorMessage: extra.errorMessage } : {}),
      ...(extra?.previewUrl !== undefined ? { previewUrl: extra.previewUrl } : {}),
      ...(extra?.executionStatus !== undefined ? { executionStatus: extra.executionStatus } : {}),
      ...(extra?.validationStatus !== undefined ? { validationStatus: extra.validationStatus } : {}),
      updatedAt: new Date().toISOString(),
      ...(status === 'completed' || status === 'failed' ? { completedAt: new Date().toISOString() } : {}),
    };
    this.generations.set(generationId, updated);
    if (status === 'completed') {
      const project = this.projects.get(existing.projectId);
      if (project) {
        this.projects.set(project.id, { ...project, currentGenerationId: generationId });
      }
    }
    this.onMutate();
    return updated;
  }

  async createManualVersion(input: ManualVersionInput): Promise<Generation> {
    const now = new Date().toISOString();
    const version: Generation = {
      id: input.id,
      projectId: input.parent.projectId,
      ...(input.parent.userId !== undefined ? { userId: input.parent.userId } : {}),
      parentGenerationId: input.parent.id,
      revisionRequest: input.revisionRequest,
      status: 'completed',
      executionStatus: 'completed',
      validationStatus: input.parent.validationStatus ?? 'pending',
      repairAttempts: 0,
      maxRepairAttempts: input.parent.maxRepairAttempts,
      iterationCount: 0,
      maxIterations: input.parent.maxIterations,
      createdAt: now,
      updatedAt: now,
      completedAt: now,
    };
    this.generations.set(version.id, version);
    if (input.designSpec) await this.saveDesignSpecification(version.id, input.designSpec);
    for (const artifact of input.artifacts) {
      await this.saveFileArtifact({ ...artifact, generationId: version.id });
    }
    const project = this.projects.get(version.projectId);
    if (project) {
      this.projects.set(project.id, { ...project, currentGenerationId: version.id, updatedAt: now });
    }
    this.onMutate();
    return version;
  }

  async incrementGenerationIteration(generationId: string): Promise<Generation> {
    const existing = this.generations.get(generationId);
    if (!existing) throw new NotFoundError('Generation', generationId);
    const updated: Generation = {
      ...existing,
      iterationCount: existing.iterationCount + 1,
      updatedAt: new Date().toISOString(),
    };
    this.generations.set(generationId, updated);
    return updated;
  }

  async incrementRepairAttempts(generationId: string): Promise<Generation> {
    const existing = this.generations.get(generationId);
    if (!existing) throw new NotFoundError('Generation', generationId);
    const updated: Generation = {
      ...existing,
      repairAttempts: existing.repairAttempts + 1,
      updatedAt: new Date().toISOString(),
    };
    this.generations.set(generationId, updated);
    return updated;
  }

  async createTask(taskInput: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>): Promise<Task> {
    const now = new Date().toISOString();
    const task: Task = {
      ...taskInput,
      id: `task_${randomUUID().slice(0, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.id, task);
    return task;
  }

  async getTask(taskId: string): Promise<Task | null> {
    return this.tasks.get(taskId) ?? null;
  }

  async listTasks(generationId: string): Promise<Task[]> {
    return Array.from(this.tasks.values()).filter((t) => t.generationId === generationId);
  }

  async updateTaskStatus(taskId: string, status: TaskStatus): Promise<Task> {
    const existing = this.tasks.get(taskId);
    if (!existing) throw new NotFoundError('Task', taskId);
    assertValidTaskTransition(existing.status, status);
    const updated: Task = {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
    };
    this.tasks.set(taskId, updated);
    return updated;
  }

  async saveTaskResult(resultInput: Omit<TaskResult, 'id' | 'createdAt'>): Promise<TaskResult> {
    const result: TaskResult = {
      ...resultInput,
      id: `res_${randomUUID().slice(0, 8)}`,
      createdAt: new Date().toISOString(),
    };
    this.taskResults.set(result.taskId, result);
    return result;
  }

  async getTaskResult(taskId: string): Promise<TaskResult | null> {
    return this.taskResults.get(taskId) ?? null;
  }

  async recordAgentRun(runInput: Omit<AgentRun, 'id'> & { id?: string }): Promise<AgentRun> {
    const run: AgentRun = {
      ...runInput,
      dependsOn: runInput.dependsOn ?? [],
      executionMode: runInput.executionMode ?? 'live',
      id: runInput.id ?? `run_${randomUUID().slice(0, 8)}`,
    };
    this.agentRuns.set(run.id, run);
    this.onMutate();
    return run;
  }

  async listAgentRuns(generationId: string): Promise<AgentRun[]> {
    return Array.from(this.agentRuns.values())
      .filter((r) => r.generationId === generationId)
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
  }

  async recordToolInvocation(invocation: ToolInvocationRecord): Promise<ToolInvocationRecord> {
    this.toolInvocations.set(invocation.id, invocation);
    this.onMutate();
    return invocation;
  }

  async listToolInvocations(generationId: string): Promise<ToolInvocationRecord[]> {
    return Array.from(this.toolInvocations.values())
      .filter((t) => t.generationId === generationId)
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
  }

  async recordWorkflowTransition(
    transitionInput: Omit<WorkflowTransitionRecord, 'id'>
  ): Promise<WorkflowTransitionRecord> {
    const rec: WorkflowTransitionRecord = {
      ...transitionInput,
      id: `tr_${randomUUID().slice(0, 8)}`,
    };
    this.workflowTransitions.set(rec.id, rec);
    this.onMutate();
    return rec;
  }

  async listWorkflowTransitions(generationId: string): Promise<WorkflowTransitionRecord[]> {
    return Array.from(this.workflowTransitions.values())
      .filter((t) => t.generationId === generationId)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }

  async saveDesignSpecification(generationId: string, spec: DesignSpecification): Promise<DesignSpecification> {
    const saved: DesignSpecification = {
      ...spec,
      id: `dspec_${randomUUID().slice(0, 8)}`, // never trust model-supplied ids: they collide across runs
      generationId,
    };
    this.designSpecs.set(generationId, saved);
    return saved;
  }

  async getDesignSpecification(generationId: string): Promise<DesignSpecification | null> {
    return this.designSpecs.get(generationId) ?? null;
  }

  async saveQAReport(generationId: string, report: QAReport): Promise<QAReport> {
    const saved: QAReport = {
      ...report,
      id: `qa_${randomUUID().slice(0, 8)}`, // never trust model-supplied ids: they collide across runs
      generationId,
      createdAt: report.createdAt ?? new Date().toISOString(),
    };
    this.qaReports.set(generationId, saved);
    return saved;
  }

  async getQAReport(generationId: string): Promise<QAReport | null> {
    return this.qaReports.get(generationId) ?? null;
  }

  async recordDelegation(request: {
    generationId: string;
    targetAgent: 'designer' | 'builder' | 'qa';
    task: string;
    reason: string;
    expectedOutput?: string;
  }): Promise<{ taskId: string; queued: boolean }> {
    const created = await this.createTask({
      generationId: request.generationId,
      assignedAgent: request.targetAgent,
      title: `${request.targetAgent}: ${request.task.slice(0, 60)}`,
      description: `${request.task}\nReason: ${request.reason}`,
      status: 'pending',
      dependsOn: [],
      retryCount: 0,
      expectedOutput: request.expectedOutput,
    });
    return { taskId: created.id, queued: true };
  }

  async saveSandboxSession(session: SandboxSession): Promise<SandboxSession> {
    this.sandboxSessions.set(session.generationId, session);
    this.onMutate();
    return session;
  }

  async getSandboxSession(generationId: string): Promise<SandboxSession | null> {
    return this.sandboxSessions.get(generationId) ?? null;
  }

  async updateSandboxSessionStatus(
    generationId: string,
    status: SandboxStatus,
    destroyedAt?: string
  ): Promise<void> {
    const existing = this.sandboxSessions.get(generationId);
    if (!existing) return;
    this.sandboxSessions.set(generationId, {
      ...existing,
      status,
      updatedAt: new Date().toISOString(),
      ...(destroyedAt ? { destroyedAt } : {}),
    });
    this.onMutate();
  }

  async saveFileArtifact(
    artifactInput: Omit<FileArtifact, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<FileArtifact> {
    const now = new Date().toISOString();
    const existing = Array.from(this.fileArtifacts.values()).find(
      (a) => a.generationId === artifactInput.generationId && a.path === artifactInput.path
    );
    const artifact: FileArtifact = {
      ...artifactInput,
      id: existing?.id ?? `art_${randomUUID().slice(0, 8)}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.fileArtifacts.set(artifact.id, artifact);
    this.onMutate();
    return artifact;
  }

  async listFileArtifacts(generationId: string): Promise<FileArtifact[]> {
    return Array.from(this.fileArtifacts.values()).filter((a) => a.generationId === generationId);
  }
}

export interface PersistedStoreSnapshot {
  projects: Project[];
  generations: Generation[];
  tasks: Task[];
  taskResults: TaskResult[];
  agentRuns: AgentRun[];
  toolInvocations: ToolInvocationRecord[];
  workflowTransitions: WorkflowTransitionRecord[];
  designSpecs: Array<[string, DesignSpecification]>;
  qaReports: Array<[string, QAReport]>;
  sandboxSessions: SandboxSession[];
  fileArtifacts: FileArtifact[];
}


export class PostgresAakaarRepository implements AakaarRepository {
  constructor(private readonly db: NeonDb) {}

  async createProject(input: { id?: string; userId?: string | null; claimTokenHash?: string; name: string; businessSpec: BusinessSpecification }): Promise<Project> {
    const id = input.id ?? `proj_${randomUUID().slice(0, 8)}`;
    const now = new Date();
    await this.db.insert(schema.projects).values({
      id,
      userId: input.userId ?? null,
      claimTokenHash: input.claimTokenHash ?? null,
      name: input.name,
      businessSpec: input.businessSpec,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id,
      ...(input.userId !== undefined ? { userId: input.userId } : {}),
      name: input.name,
      businessSpec: input.businessSpec,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }

  async getProject(projectId: string): Promise<Project | null> {
    const rows = await this.db.select().from(schema.projects).where(eq(schema.projects.id, projectId));
    const row = rows[0];
    return row ? rowToProject(row) : null;
  }

  async listUserProjects(userId: string): Promise<Project[]> {
    const rows = await this.db
      .select()
      .from(schema.projects)
      .where(eq(schema.projects.userId, userId))
      .orderBy(desc(schema.projects.updatedAt));
    return rows.map(rowToProject);
  }

  async listUserGenerations(userId: string): Promise<Generation[]> {
    const rows = await this.db
      .select()
      .from(schema.generations)
      .where(eq(schema.generations.userId, userId))
      .orderBy(asc(schema.generations.createdAt));
    return rows.map(rowToGeneration);
  }

  async claimProject(projectId: string, userId: string, claimTokenHash: string): Promise<boolean> {
    const claimed = await this.db
      .update(schema.projects)
      .set({ userId, claimTokenHash: null })
      .where(
        and(
          eq(schema.projects.id, projectId),
          isNull(schema.projects.userId),
          eq(schema.projects.claimTokenHash, claimTokenHash)
        )
      )
      .returning({ id: schema.projects.id });
    if (claimed.length === 0) return false;
    await this.db
      .update(schema.generations)
      .set({ userId })
      .where(and(eq(schema.generations.projectId, projectId), isNull(schema.generations.userId)));
    return true;
  }

  async getBusinessSpecification(projectId: string): Promise<BusinessSpecification | null> {
    const proj = await this.getProject(projectId);
    return proj?.businessSpec ?? null;
  }

  async updateProjectBusinessSpec(
    projectId: string,
    partial: Partial<BusinessSpecification>
  ): Promise<Project> {
    const existing = await this.getProject(projectId);
    if (!existing) throw new NotFoundError('Project', projectId);
    const mergedSpec: BusinessSpecification = {
      ...existing.businessSpec,
      ...partial,
      ...(partial.contactInfo
        ? { contactInfo: { ...existing.businessSpec.contactInfo, ...partial.contactInfo } }
        : {}),
    };
    const now = new Date();
    await this.db
      .update(schema.projects)
      .set({ businessSpec: mergedSpec, updatedAt: now })
      .where(eq(schema.projects.id, projectId));
    return {
      ...existing,
      businessSpec: mergedSpec,
      updatedAt: now.toISOString(),
    };
  }

  async createGeneration(input: {
    id?: string;
    projectId: string;
    userId?: string | null;
    goal?: string;
    parentGenerationId?: string | null;
    revisionRequest?: string | null;
    maxRepairAttempts?: number;
    maxIterations?: number;
  }): Promise<Generation> {
    const project = await this.getProject(input.projectId);
    const effectiveUserId = resolveConsistentGenerationUserId(project?.userId, input.userId);
    const id = input.id ?? `gen_${randomUUID().slice(0, 8)}`;
    const now = new Date();
    const maxRepairAttempts = input.maxRepairAttempts ?? 2;
    const maxIterations = input.maxIterations ?? 12;
    await this.db.insert(schema.generations).values({
      id,
      projectId: input.projectId,
      userId: effectiveUserId ?? null,
      goal: input.goal,
      parentGenerationId: input.parentGenerationId ?? null,
      revisionRequest: input.revisionRequest ?? null,
      status: 'pending',
      executionStatus: 'pending',
      validationStatus: 'pending',
      repairAttempts: 0,
      maxRepairAttempts,
      iterationCount: 0,
      maxIterations,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id,
      projectId: input.projectId,
      ...(effectiveUserId !== undefined ? { userId: effectiveUserId } : {}),
      ...(input.goal !== undefined ? { goal: input.goal } : {}),
      ...(input.parentGenerationId ? { parentGenerationId: input.parentGenerationId } : {}),
      ...(input.revisionRequest ? { revisionRequest: input.revisionRequest } : {}),
      status: 'pending',
      executionStatus: 'pending',
      validationStatus: 'pending',
      repairAttempts: 0,
      maxRepairAttempts,
      iterationCount: 0,
      maxIterations,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }

  async getGeneration(generationId: string): Promise<Generation | null> {
    const rows = await this.db.select().from(schema.generations).where(eq(schema.generations.id, generationId));
    const row = rows[0];
    return row ? rowToGeneration(row) : null;
  }

  async listGenerations(): Promise<Generation[]> {
    const rows = await this.db
      .select()
      .from(schema.generations)
      .orderBy(desc(schema.generations.createdAt));
    return rows.map(rowToGeneration);
  }

  async listProjectGenerations(projectId: string): Promise<Generation[]> {
    const rows = await this.db
      .select()
      .from(schema.generations)
      .where(eq(schema.generations.projectId, projectId))
      .orderBy(asc(schema.generations.createdAt));
    return rows.map(rowToGeneration);
  }

  async setProjectCurrentGeneration(projectId: string, generationId: string): Promise<Project> {
    const existing = await this.getProject(projectId);
    if (!existing) throw new NotFoundError('Project', projectId);
    const now = new Date();
    await this.db
      .update(schema.projects)
      .set({ currentGenerationId: generationId, updatedAt: now })
      .where(eq(schema.projects.id, projectId));
    return { ...existing, currentGenerationId: generationId, updatedAt: now.toISOString() };
  }

  async updateGenerationStatus(
    generationId: string,
    status: GenerationStatus,
    extra?: {
      errorMessage?: string;
      previewUrl?: string;
      executionStatus?: ExecutionStatus;
      validationStatus?: ValidationStatus;
    }
  ): Promise<Generation> {
    const existing = await this.getGeneration(generationId);
    if (!existing) throw new NotFoundError('Generation', generationId);
    assertValidGenerationTransition(existing.status, status);

    if (existing.status !== status) {
      await this.recordWorkflowTransition({
        generationId,
        fromStatus: existing.status,
        toStatus: status,
        reason: extra?.errorMessage,
        timestamp: new Date().toISOString(),
      });
    }

    const now = new Date();
    await this.db
      .update(schema.generations)
      .set({
        status,
        ...(extra?.executionStatus !== undefined ? { executionStatus: extra.executionStatus } : {}),
        ...(extra?.validationStatus !== undefined ? { validationStatus: extra.validationStatus } : {}),
        ...(extra?.errorMessage !== undefined ? { errorMessage: extra.errorMessage } : {}),
        ...(extra?.previewUrl !== undefined ? { previewUrl: extra.previewUrl } : {}),
        updatedAt: now,
        ...(status === 'completed' || status === 'failed' ? { completedAt: now } : {}),
      })
      .where(eq(schema.generations.id, generationId));

    if (status === 'completed') {
      await this.db
        .update(schema.projects)
        .set({ currentGenerationId: generationId, updatedAt: now })
        .where(eq(schema.projects.id, existing.projectId));
    }

    const updated = await this.getGeneration(generationId);
    if (!updated) throw new NotFoundError('Generation', generationId);
    return updated;
  }

  async createManualVersion(input: ManualVersionInput): Promise<Generation> {
    const { id, parent } = input;
    const now = new Date();
    const writes = [
      this.db.insert(schema.generations).values({
        id,
        projectId: parent.projectId,
        userId: parent.userId ?? null,
        parentGenerationId: parent.id,
        revisionRequest: input.revisionRequest,
        status: 'completed',
        executionStatus: 'completed',
        validationStatus: parent.validationStatus ?? 'pending',
        repairAttempts: 0,
        maxRepairAttempts: parent.maxRepairAttempts,
        iterationCount: 0,
        maxIterations: parent.maxIterations,
        createdAt: now,
        updatedAt: now,
        completedAt: now,
      }),
      ...(input.designSpec
        ? [
            this.db.insert(schema.designSpecifications).values({
              id: `dspec_${randomUUID().slice(0, 8)}`,
              generationId: id,
              version: input.designSpec.version ?? 1,
              specification: input.designSpec,
            }),
          ]
        : []),
      ...(input.artifacts.length > 0
        ? [
            this.db.insert(schema.fileArtifacts).values(
              input.artifacts.map((a) => ({
                id: `art_${randomUUID().slice(0, 8)}`,
                generationId: id,
                path: a.path,
                storageKey: a.storageKey,
                checksum: a.checksum,
                category: a.category ?? 'source',
                sizeBytes: a.sizeBytes,
                contentType: a.contentType,
                createdByAgent: a.createdByAgent,
                createdAt: now,
                updatedAt: now,
              }))
            ),
          ]
        : []),
      this.db
        .update(schema.projects)
        .set({ currentGenerationId: id, updatedAt: now })
        .where(eq(schema.projects.id, parent.projectId)),
    ];
    // Query budget: one Neon batch (one HTTP request) for the whole version, however many artifacts.
    await this.db.batch(writes as unknown as Parameters<NeonDb['batch']>[0]);
    return {
      id,
      projectId: parent.projectId,
      ...(parent.userId !== undefined ? { userId: parent.userId } : {}),
      parentGenerationId: parent.id,
      revisionRequest: input.revisionRequest,
      status: 'completed',
      executionStatus: 'completed',
      validationStatus: parent.validationStatus ?? 'pending',
      repairAttempts: 0,
      maxRepairAttempts: parent.maxRepairAttempts,
      iterationCount: 0,
      maxIterations: parent.maxIterations,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      completedAt: now.toISOString(),
    };
  }

  async incrementGenerationIteration(generationId: string): Promise<Generation> {
    const existing = await this.getGeneration(generationId);
    if (!existing) throw new NotFoundError('Generation', generationId);
    await this.db
      .update(schema.generations)
      .set({ iterationCount: existing.iterationCount + 1, updatedAt: new Date() })
      .where(eq(schema.generations.id, generationId));
    return (await this.getGeneration(generationId))!;
  }

  async incrementRepairAttempts(generationId: string): Promise<Generation> {
    const existing = await this.getGeneration(generationId);
    if (!existing) throw new NotFoundError('Generation', generationId);
    await this.db
      .update(schema.generations)
      .set({ repairAttempts: existing.repairAttempts + 1, updatedAt: new Date() })
      .where(eq(schema.generations.id, generationId));
    return (await this.getGeneration(generationId))!;
  }

  async createTask(taskInput: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>): Promise<Task> {
    const id = `task_${randomUUID().slice(0, 8)}`;
    const now = new Date();
    await this.db.insert(schema.tasks).values({
      id,
      generationId: taskInput.generationId,
      assignedAgent: taskInput.assignedAgent,
      title: taskInput.title,
      description: taskInput.description,
      status: taskInput.status,
      dependsOn: taskInput.dependsOn,
      retryCount: taskInput.retryCount,
      expectedOutput: taskInput.expectedOutput,
      createdAt: now,
      updatedAt: now,
    });
    return {
      ...taskInput,
      id,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  }

  async getTask(taskId: string): Promise<Task | null> {
    const rows = await this.db.select().from(schema.tasks).where(eq(schema.tasks.id, taskId));
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      generationId: row.generationId,
      assignedAgent: row.assignedAgent as Task['assignedAgent'],
      title: row.title,
      description: row.description,
      status: row.status as TaskStatus,
      dependsOn: row.dependsOn,
      retryCount: row.retryCount,
      expectedOutput: row.expectedOutput ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listTasks(generationId: string): Promise<Task[]> {
    const rows = await this.db.select().from(schema.tasks).where(eq(schema.tasks.generationId, generationId));
    return rows.map((row) => ({
      id: row.id,
      generationId: row.generationId,
      assignedAgent: row.assignedAgent as Task['assignedAgent'],
      title: row.title,
      description: row.description,
      status: row.status as TaskStatus,
      dependsOn: row.dependsOn,
      retryCount: row.retryCount,
      expectedOutput: row.expectedOutput ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async updateTaskStatus(taskId: string, status: TaskStatus): Promise<Task> {
    const existing = await this.getTask(taskId);
    if (!existing) throw new NotFoundError('Task', taskId);
    assertValidTaskTransition(existing.status, status);
    await this.db
      .update(schema.tasks)
      .set({ status, updatedAt: new Date() })
      .where(eq(schema.tasks.id, taskId));
    return (await this.getTask(taskId))!;
  }

  async saveTaskResult(resultInput: Omit<TaskResult, 'id' | 'createdAt'>): Promise<TaskResult> {
    const id = `res_${randomUUID().slice(0, 8)}`;
    const now = new Date();
    await this.db.insert(schema.taskResults).values({
      id,
      taskId: resultInput.taskId,
      generationId: resultInput.generationId,
      agentRole: resultInput.agentRole,
      success: resultInput.success ? 1 : 0,
      output: resultInput.output,
      error: resultInput.error,
      createdAt: now,
    });
    return { ...resultInput, id, createdAt: now.toISOString() };
  }

  async getTaskResult(taskId: string): Promise<TaskResult | null> {
    const rows = await this.db
      .select()
      .from(schema.taskResults)
      .where(eq(schema.taskResults.taskId, taskId));
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      taskId: row.taskId,
      generationId: row.generationId,
      agentRole: row.agentRole as TaskResult['agentRole'],
      success: row.success === 1,
      output: row.output,
      error: row.error ?? undefined,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async recordAgentRun(runInput: Omit<AgentRun, 'id'> & { id?: string }): Promise<AgentRun> {
    const id = runInput.id ?? `run_${randomUUID().slice(0, 8)}`;
    const dependsOn = runInput.dependsOn ?? [];
    const executionMode = runInput.executionMode ?? 'live';
    const modelCalls = runInput.modelCalls ?? 1;
    const isRepair = runInput.isRepair ?? false;
    await this.db.insert(schema.agentRuns).values({
      id,
      generationId: runInput.generationId,
      taskId: runInput.taskId,
      dependsOn,
      agentId: runInput.agentId,
      agentRole: runInput.agentRole,
      provider: runInput.provider,
      modelId: runInput.modelId,
      modelCalls,
      sdkSteps: runInput.sdkSteps,
      toolExecutions: runInput.toolExecutions,
      retries: runInput.retries,
      isRepair: isRepair ? 1 : 0,
      executionMode,
      status: runInput.status,
      decisionSummary: runInput.decisionSummary,
      inputSummary: runInput.inputSummary,
      outputSummary: runInput.outputSummary,
      promptTokens: runInput.promptTokens,
      completionTokens: runInput.completionTokens,
      reasoningTokens: runInput.reasoningTokens,
      totalTokens: runInput.totalTokens,
      estimatedCostUsd: runInput.estimatedCostUsd,
      actualCostUsd: runInput.actualCostUsd,
      remainingRequestsBudget: runInput.remainingRequestsBudget,
      remainingUsdBudget: runInput.remainingUsdBudget,
      durationMs: runInput.durationMs,
      error: runInput.error,
      startedAt: new Date(runInput.startedAt),
      completedAt: runInput.completedAt ? new Date(runInput.completedAt) : undefined,
    });
    return { ...runInput, id, dependsOn, executionMode, modelCalls, isRepair };
  }

  async listAgentRuns(generationId: string): Promise<AgentRun[]> {
    const rows = await this.db
      .select()
      .from(schema.agentRuns)
      .where(eq(schema.agentRuns.generationId, generationId));
    return rows.map((row) => ({
      id: row.id,
      generationId: row.generationId,
      taskId: row.taskId ?? undefined,
      dependsOn: row.dependsOn ?? [],
      agentId: row.agentId ?? undefined,
      agentRole: row.agentRole as AgentRun['agentRole'],
      provider: row.provider ?? undefined,
      modelId: row.modelId,
      modelCalls: row.modelCalls ?? 1,
      sdkSteps: row.sdkSteps ?? undefined,
      toolExecutions: row.toolExecutions ?? undefined,
      retries: row.retries ?? undefined,
      isRepair: row.isRepair === 1,
      executionMode: (row.executionMode as AgentRun['executionMode']) ?? 'live',
      status: row.status as AgentRun['status'],
      decisionSummary: row.decisionSummary ?? undefined,
      inputSummary: row.inputSummary ?? undefined,
      outputSummary: row.outputSummary ?? undefined,
      promptTokens: row.promptTokens ?? undefined,
      completionTokens: row.completionTokens ?? undefined,
      reasoningTokens: row.reasoningTokens ?? undefined,
      totalTokens: row.totalTokens ?? undefined,
      estimatedCostUsd: row.estimatedCostUsd ?? undefined,
      actualCostUsd: row.actualCostUsd ?? undefined,
      remainingRequestsBudget: row.remainingRequestsBudget ?? undefined,
      remainingUsdBudget: row.remainingUsdBudget ?? undefined,
      durationMs: row.durationMs ?? undefined,
      error: row.error ?? undefined,
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt?.toISOString(),
    }));
  }

  async recordToolInvocation(invocation: ToolInvocationRecord): Promise<ToolInvocationRecord> {
    await this.db.insert(schema.toolInvocations).values({
      id: invocation.id,
      generationId: invocation.generationId,
      agentRunId: invocation.agentRunId,
      agentRole: invocation.agentRole,
      toolName: invocation.toolName,
      inputArguments: invocation.inputArguments,
      status: invocation.status,
      startedAt: new Date(invocation.startedAt),
      completedAt: new Date(invocation.completedAt),
      durationMs: invocation.durationMs,
      result: invocation.result,
      error: invocation.error,
    });
    return invocation;
  }

  async listToolInvocations(generationId: string): Promise<ToolInvocationRecord[]> {
    const rows = await this.db
      .select()
      .from(schema.toolInvocations)
      .where(eq(schema.toolInvocations.generationId, generationId));
    return rows.map((row) => ({
      id: row.id,
      generationId: row.generationId,
      agentRunId: row.agentRunId ?? undefined,
      agentRole: row.agentRole as ToolInvocationRecord['agentRole'],
      toolName: row.toolName,
      inputArguments: row.inputArguments,
      status: row.status as ToolInvocationRecord['status'],
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt.toISOString(),
      durationMs: row.durationMs,
      result: row.result,
      error: row.error ?? undefined,
    }));
  }

  async recordWorkflowTransition(
    transitionInput: Omit<WorkflowTransitionRecord, 'id'>
  ): Promise<WorkflowTransitionRecord> {
    const id = `tr_${randomUUID().slice(0, 8)}`;
    await this.db.insert(schema.workflowTransitions).values({
      id,
      generationId: transitionInput.generationId,
      fromStatus: transitionInput.fromStatus,
      toStatus: transitionInput.toStatus,
      reason: transitionInput.reason,
      timestamp: new Date(transitionInput.timestamp),
    });
    return { ...transitionInput, id };
  }

  async listWorkflowTransitions(generationId: string): Promise<WorkflowTransitionRecord[]> {
    const rows = await this.db
      .select()
      .from(schema.workflowTransitions)
      .where(eq(schema.workflowTransitions.generationId, generationId));
    return rows.map((row) => ({
      id: row.id,
      generationId: row.generationId,
      fromStatus: row.fromStatus as WorkflowTransitionRecord['fromStatus'],
      toStatus: row.toStatus as WorkflowTransitionRecord['toStatus'],
      reason: row.reason ?? undefined,
      timestamp: row.timestamp.toISOString(),
    }));
  }

  async saveDesignSpecification(generationId: string, spec: DesignSpecification): Promise<DesignSpecification> {
    const id = `dspec_${randomUUID().slice(0, 8)}`; // never trust model-supplied ids: they collide across runs
    await this.db.insert(schema.designSpecifications).values({
      id,
      generationId,
      version: spec.version ?? 1,
      specification: spec,
    });
    return { ...spec, id, generationId };
  }

  async getDesignSpecification(generationId: string): Promise<DesignSpecification | null> {
    const rows = await this.db
      .select()
      .from(schema.designSpecifications)
      .where(eq(schema.designSpecifications.generationId, generationId))
      .orderBy(desc(schema.designSpecifications.createdAt));
    const row = rows[0];
    if (!row) return null;
    return { ...row.specification, id: row.id, generationId };
  }

  async saveQAReport(generationId: string, report: QAReport): Promise<QAReport> {
    const id = `qa_${randomUUID().slice(0, 8)}`; // never trust model-supplied ids: they collide across runs
    await this.db.insert(schema.qaReports).values({
      id,
      generationId,
      status: report.status,
      report,
    });
    return { ...report, id, generationId, createdAt: new Date().toISOString() };
  }

  async getQAReport(generationId: string): Promise<QAReport | null> {
    const rows = await this.db
      .select()
      .from(schema.qaReports)
      .where(eq(schema.qaReports.generationId, generationId))
      .orderBy(desc(schema.qaReports.createdAt));
    const row = rows[0];
    if (!row) return null;
    return { ...row.report, id: row.id, generationId, createdAt: row.createdAt.toISOString() };
  }

  async recordDelegation(request: {
    generationId: string;
    targetAgent: 'designer' | 'builder' | 'qa';
    task: string;
    reason: string;
    expectedOutput?: string;
  }): Promise<{ taskId: string; queued: boolean }> {
    const created = await this.createTask({
      generationId: request.generationId,
      assignedAgent: request.targetAgent,
      title: `${request.targetAgent}: ${request.task.slice(0, 60)}`,
      description: `${request.task}\nReason: ${request.reason}`,
      status: 'pending',
      dependsOn: [],
      retryCount: 0,
      expectedOutput: request.expectedOutput,
    });
    return { taskId: created.id, queued: true };
  }

  async saveSandboxSession(session: SandboxSession): Promise<SandboxSession> {
    await this.db.insert(schema.sandboxSessions).values({
      id: session.id,
      generationId: session.generationId,
      provider: session.provider,
      containerId: session.containerId,
      workspacePath: session.workspacePath,
      status: session.status,
      previewUrl: session.previewUrl,
      previewPort: session.previewPort,
      createdAt: new Date(session.createdAt),
      updatedAt: new Date(session.updatedAt),
      destroyedAt: session.destroyedAt ? new Date(session.destroyedAt) : undefined,
    });
    return session;
  }

  async getSandboxSession(generationId: string): Promise<SandboxSession | null> {
    const rows = await this.db
      .select()
      .from(schema.sandboxSessions)
      .where(eq(schema.sandboxSessions.generationId, generationId))
      .orderBy(desc(schema.sandboxSessions.createdAt));
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      generationId: row.generationId,
      provider: row.provider,
      containerId: row.containerId ?? undefined,
      workspacePath: row.workspacePath,
      status: row.status as SandboxStatus,
      previewUrl: row.previewUrl ?? undefined,
      previewPort: row.previewPort ?? undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      destroyedAt: row.destroyedAt?.toISOString(),
    };
  }

  async updateSandboxSessionStatus(
    generationId: string,
    status: SandboxStatus,
    destroyedAt?: string
  ): Promise<void> {
    await this.db
      .update(schema.sandboxSessions)
      .set({
        status,
        updatedAt: new Date(),
        ...(destroyedAt ? { destroyedAt: new Date(destroyedAt) } : {}),
      })
      .where(eq(schema.sandboxSessions.generationId, generationId));
  }

  async saveFileArtifact(
    artifactInput: Omit<FileArtifact, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<FileArtifact> {
    const id = `art_${randomUUID().slice(0, 8)}`;
    const now = new Date();
    await this.db.insert(schema.fileArtifacts).values({
      id,
      generationId: artifactInput.generationId,
      path: artifactInput.path,
      storageKey: artifactInput.storageKey,
      checksum: artifactInput.checksum,
      category: artifactInput.category ?? 'source',
      sizeBytes: artifactInput.sizeBytes,
      contentType: artifactInput.contentType,
      createdByAgent: artifactInput.createdByAgent,
      createdAt: now,
      updatedAt: now,
    });
    return { ...artifactInput, id, createdAt: now.toISOString(), updatedAt: now.toISOString() };
  }

  async listFileArtifacts(generationId: string): Promise<FileArtifact[]> {
    const rows = await this.db
      .select()
      .from(schema.fileArtifacts)
      .where(eq(schema.fileArtifacts.generationId, generationId));
    return rows.map((row) => ({
      id: row.id,
      generationId: row.generationId,
      path: row.path,
      storageKey: row.storageKey ?? undefined,
      checksum: row.checksum ?? undefined,
      category: (row.category as FileArtifact['category']) ?? 'source',
      sizeBytes: row.sizeBytes,
      contentType: row.contentType,
      createdByAgent: row.createdByAgent as FileArtifact['createdByAgent'],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }
}

function resolveConsistentGenerationUserId(
  projectUserId: string | null | undefined,
  generationUserId: string | null | undefined
): string | null | undefined {
  if (projectUserId != null) {
    if (generationUserId != null && generationUserId !== projectUserId) {
      throw new ValidationError('Generation userId must match owning project userId.', {
        projectUserId,
        generationUserId,
      });
    }
    return generationUserId ?? projectUserId;
  }
  return generationUserId;
}
