import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AgentRun,
  BusinessSpecification,
  DesignSpecification,
  ExecutionStatus,
  FileArtifact,
  Generation,
  GenerationStatus,
  Project,
  QAReport,
  SandboxSession,
  Task,
  TaskResult,
  TaskStatus,
  ToolInvocationRecord,
  ValidationStatus,
  WorkflowTransitionRecord,
} from '@aakaar/shared';
import { findWorkspaceRoot } from './workspace-root.js';
import { InMemoryAakaarRepository, type PersistedStoreSnapshot } from './worker-client.js';
export * from './worker-client.js';

export class FileAakaarRepository extends InMemoryAakaarRepository {
  public readonly filePath: string;
  private lastLoadedMtimeMs = -1;

  constructor(
    filePath = process.env.AAKAAR_DATA_FILE ??
      path.join(findWorkspaceRoot(), '.aakaar-data', 'store.json')
  ) {
    super();
    this.filePath = path.resolve(filePath);
    this.loadFromDisk();
  }

  private syncFromDiskIfChanged(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const stat = fs.statSync(this.filePath);
      if (stat.mtimeMs > this.lastLoadedMtimeMs) {
        this.loadFromDisk();
      }
    } catch {
      // Ignore transient stat errors
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const stat = fs.statSync(this.filePath);
      const raw = fs.readFileSync(this.filePath, 'utf8');
      if (!raw.trim()) return;
      const snap = JSON.parse(raw) as PersistedStoreSnapshot;
      this.projects.clear();
      this.generations.clear();
      this.tasks.clear();
      this.taskResults.clear();
      this.agentRuns.clear();
      this.toolInvocations.clear();
      this.workflowTransitions.clear();
      this.designSpecs.clear();
      this.qaReports.clear();
      this.sandboxSessions.clear();
      this.fileArtifacts.clear();
      for (const p of snap.projects ?? []) this.projects.set(p.id, p);
      for (const g of snap.generations ?? []) this.generations.set(g.id, g);
      for (const t of snap.tasks ?? []) this.tasks.set(t.id, t);
      for (const r of snap.taskResults ?? []) this.taskResults.set(r.taskId, r);
      for (const a of snap.agentRuns ?? []) this.agentRuns.set(a.id, a);
      for (const ti of snap.toolInvocations ?? []) this.toolInvocations.set(ti.id, ti);
      for (const wt of snap.workflowTransitions ?? []) this.workflowTransitions.set(wt.id, wt);
      for (const [gid, ds] of snap.designSpecs ?? []) this.designSpecs.set(gid, ds);
      for (const [gid, qa] of snap.qaReports ?? []) this.qaReports.set(gid, qa);
      for (const ss of snap.sandboxSessions ?? []) this.sandboxSessions.set(ss.generationId, ss);
      for (const fa of snap.fileArtifacts ?? []) this.fileArtifacts.set(fa.id, fa);
      this.lastLoadedMtimeMs = stat.mtimeMs;
    } catch {
      // Ignore corrupt/missing initial snapshot
    }
  }

  protected override onMutate(): void {
    const snap: PersistedStoreSnapshot = {
      projects: Array.from(this.projects.values()),
      generations: Array.from(this.generations.values()),
      tasks: Array.from(this.tasks.values()),
      taskResults: Array.from(this.taskResults.values()),
      agentRuns: Array.from(this.agentRuns.values()),
      toolInvocations: Array.from(this.toolInvocations.values()),
      workflowTransitions: Array.from(this.workflowTransitions.values()),
      designSpecs: Array.from(this.designSpecs.entries()),
      qaReports: Array.from(this.qaReports.entries()),
      sandboxSessions: Array.from(this.sandboxSessions.values()),
      fileArtifacts: Array.from(this.fileArtifacts.values()),
    };
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(snap, null, 2), 'utf8');
    try {
      this.lastLoadedMtimeMs = fs.statSync(this.filePath).mtimeMs;
    } catch {
      // ignore
    }
  }

  override async getProject(projectId: string): Promise<Project | null> {
    this.syncFromDiskIfChanged();
    return super.getProject(projectId);
  }

  override async getGeneration(generationId: string): Promise<Generation | null> {
    this.syncFromDiskIfChanged();
    return super.getGeneration(generationId);
  }

  override async listGenerations(): Promise<Generation[]> {
    this.syncFromDiskIfChanged();
    return super.listGenerations();
  }

  override async listUserProjects(userId: string): Promise<Project[]> {
    this.syncFromDiskIfChanged();
    return super.listUserProjects(userId);
  }

  override async listUserGenerations(userId: string): Promise<Generation[]> {
    this.syncFromDiskIfChanged();
    return super.listUserGenerations(userId);
  }

  override async claimProject(projectId: string, userId: string, claimTokenHash: string): Promise<boolean> {
    this.syncFromDiskIfChanged();
    return super.claimProject(projectId, userId, claimTokenHash);
  }

  override async listTasks(generationId: string): Promise<Task[]> {
    this.syncFromDiskIfChanged();
    return super.listTasks(generationId);
  }

  override async listAgentRuns(generationId: string): Promise<AgentRun[]> {
    this.syncFromDiskIfChanged();
    return super.listAgentRuns(generationId);
  }

  override async listToolInvocations(generationId: string): Promise<ToolInvocationRecord[]> {
    this.syncFromDiskIfChanged();
    return super.listToolInvocations(generationId);
  }

  override async listWorkflowTransitions(generationId: string): Promise<WorkflowTransitionRecord[]> {
    this.syncFromDiskIfChanged();
    return super.listWorkflowTransitions(generationId);
  }

  override async getDesignSpecification(generationId: string): Promise<DesignSpecification | null> {
    this.syncFromDiskIfChanged();
    return super.getDesignSpecification(generationId);
  }

  override async getQAReport(generationId: string): Promise<QAReport | null> {
    this.syncFromDiskIfChanged();
    return super.getQAReport(generationId);
  }

  override async getSandboxSession(generationId: string): Promise<SandboxSession | null> {
    this.syncFromDiskIfChanged();
    return super.getSandboxSession(generationId);
  }

  override async listFileArtifacts(generationId: string): Promise<FileArtifact[]> {
    this.syncFromDiskIfChanged();
    return super.listFileArtifacts(generationId);
  }

  override async createProject(input: { id?: string; userId?: string | null; claimTokenHash?: string; name: string; businessSpec: BusinessSpecification }): Promise<Project> {
    const res = await super.createProject(input);
    this.onMutate();
    return res;
  }

  override async createGeneration(input: {
    id?: string;
    projectId: string;
    maxRepairAttempts?: number;
    maxIterations?: number;
  }): Promise<Generation> {
    const res = await super.createGeneration(input);
    this.onMutate();
    return res;
  }

  override async createTask(taskInput: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>): Promise<Task> {
    const res = await super.createTask(taskInput);
    this.onMutate();
    return res;
  }

  override async updateTaskStatus(taskId: string, status: TaskStatus): Promise<Task> {
    const res = await super.updateTaskStatus(taskId, status);
    this.onMutate();
    return res;
  }

  override async saveTaskResult(resultInput: Omit<TaskResult, 'id' | 'createdAt'>): Promise<TaskResult> {
    const res = await super.saveTaskResult(resultInput);
    this.onMutate();
    return res;
  }

  override async saveDesignSpecification(generationId: string, spec: DesignSpecification): Promise<DesignSpecification> {
    const res = await super.saveDesignSpecification(generationId, spec);
    this.onMutate();
    return res;
  }

  override async saveQAReport(generationId: string, report: QAReport): Promise<QAReport> {
    const res = await super.saveQAReport(generationId, report);
    this.onMutate();
    return res;
  }
}
