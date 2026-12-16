import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { tool as aiTool, type CoreTool } from 'ai';
import {
  AgentRole,
  BusinessSpecification,
  ConsoleLogger,
  DesignSpecification,
  Generation,
  GenerationStatus,
  Logger,
  ObjectStorageAdapter,
  PermissionDeniedError,
  Project,
  QAReport,
  redactSecrets,
  sanitizeValue,
  Task,
  TaskResult,
  ToolInvocationRecord,
} from '@aakaar/shared';
import { SandboxManager } from '@aakaar/sandbox';

export interface BrowserController {
  open(url?: string): Promise<{ status: string; url?: string }>;
  navigate(url: string): Promise<{ url: string; title: string; statusCode: number | null }>;
  screenshot(name?: string): Promise<{ path: string; width: number; height: number }>;
  getConsoleLogs(): Promise<Array<{ type: string; text: string }>>;
  inspectPage(): Promise<{
    url: string;
    title: string;
    headings: string[];
    linkCount: number;
    formCount: number;
    buttonCount: number;
    imageCount: number;
    brokenImages: number;
    bodyTextLength: number;
  }>;
  checkResponsiveViewport(
    width: number,
    height: number
  ): Promise<{
    width: number;
    height: number;
    hasHorizontalOverflow: boolean;
    scrollWidth: number;
    clientWidth: number;
  }>;
  runSmokeTest(url: string): Promise<{
    passed: boolean;
    checks: Array<{ name: string; passed: boolean; detail?: string }>;
  }>;
  close(): Promise<void>;
}

export interface ProjectStateStore {
  getProject(projectId: string): Promise<Project | null>;
  getGeneration(generationId: string): Promise<Generation | null>;
  updateGenerationStatus(
    generationId: string,
    status: GenerationStatus,
    extra?: { errorMessage?: string; previewUrl?: string }
  ): Promise<Generation>;
  createTask(task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>): Promise<Task>;
  getTask(taskId: string): Promise<Task | null>;
  listTasks(generationId: string): Promise<Task[]>;
  getTaskResult(taskId: string): Promise<TaskResult | null>;
  saveDesignSpecification(generationId: string, spec: DesignSpecification): Promise<DesignSpecification>;
  getDesignSpecification(generationId: string): Promise<DesignSpecification | null>;
  saveQAReport(generationId: string, report: QAReport): Promise<QAReport>;
  getQAReport(generationId: string): Promise<QAReport | null>;
  getBusinessSpecification(projectId: string): Promise<BusinessSpecification | null>;
  recordDelegation(request: {
    generationId: string;
    targetAgent: 'designer' | 'builder' | 'qa';
    task: string;
    reason: string;
    expectedOutput?: string;
    isRepair?: boolean;
  }): Promise<{ taskId: string; queued: boolean }>;
}

export interface ToolExecutionContext {
  agentRole: AgentRole;
  agentRunId?: string;
  generationId: string;
  projectId: string;
  store?: ProjectStateStore;
  sandboxManager?: SandboxManager;
  browserController?: BrowserController;
  storage?: ObjectStorageAdapter;
  logger?: Logger;
  onToolInvocation?: (record: ToolInvocationRecord) => Promise<void> | void;
}

export interface ToolAuditEntry {
  timestamp: string;
  agentRole: AgentRole;
  generationId: string;
  toolName: string;
  inputMetadata: Record<string, unknown>;
  status: 'success' | 'error' | 'denied';
  durationMs: number;
  error?: string;
}

export interface RegisteredTool<TInput extends z.ZodTypeAny = z.ZodTypeAny, TOutput = unknown> {
  name: string;
  description: string;
  inputSchema: TInput;
  allowedAgents: readonly AgentRole[];
  execute: (input: z.infer<TInput>, ctx: ToolExecutionContext) => Promise<TOutput>;
}

function summarizeInputMetadata(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object') {
    return { valueType: typeof input };
  }
  const obj = input as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (key === 'content' || key === 'replaceText' || key === 'searchText') {
      summary[key] = typeof val === 'string' ? `[string:${val.length} chars]` : `[${typeof val}]`;
    } else if (typeof val === 'string' && val.length > 160) {
      summary[key] = `${val.slice(0, 160)}...(${val.length} chars)`;
    } else {
      summary[key] = val;
    }
  }
  return redactSecrets(summary);
}

export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();
  private readonly auditLog: ToolAuditEntry[] = [];
  private readonly invocations: ToolInvocationRecord[] = [];
  private readonly logger: Logger;

  constructor(logger?: Logger) {
    this.logger = logger ?? new ConsoleLogger('ToolRegistry');
  }

  register<TInput extends z.ZodTypeAny, TOutput>(tool: RegisteredTool<TInput, TOutput>): this {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered.`);
    }
    this.tools.set(tool.name, tool as unknown as RegisteredTool);
    return this;
  }

  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  listAll(): RegisteredTool[] {
    return Array.from(this.tools.values());
  }

  listForAgent(agentRole: AgentRole): RegisteredTool[] {
    return this.listAll().filter((t) => t.allowedAgents.includes(agentRole));
  }

  getAuditLog(): readonly ToolAuditEntry[] {
    return this.auditLog;
  }

  getInvocations(generationId?: string): readonly ToolInvocationRecord[] {
    if (!generationId) return this.invocations;
    return this.invocations.filter((i) => i.generationId === generationId);
  }

  async execute(name: string, rawInput: unknown, ctx: ToolExecutionContext): Promise<unknown> {
    const start = Date.now();
    const startedAt = new Date(start).toISOString();
    const registered = this.tools.get(name);

    const recordInvocation = async (
      status: 'success' | 'error' | 'denied',
      sanitizedArgs: Record<string, unknown>,
      result?: unknown,
      error?: string
    ) => {
      const end = Date.now();
      const record: ToolInvocationRecord = {
        id: `tool_${randomUUID().slice(0, 8)}`,
        generationId: ctx.generationId,
        agentRunId: ctx.agentRunId,
        agentRole: ctx.agentRole,
        toolName: name,
        inputArguments: sanitizedArgs,
        status,
        startedAt,
        completedAt: new Date(end).toISOString(),
        durationMs: end - start,
        ...(result !== undefined ? { result: sanitizeValue(result) } : {}),
        ...(error !== undefined ? { error } : {}),
      };
      this.invocations.push(record);
      if (ctx.onToolInvocation) {
        await ctx.onToolInvocation(record);
      }
    };

    if (!registered) {
      const durationMs = Date.now() - start;
      const inputMeta = summarizeInputMetadata(rawInput);
      const errMsg = `Unknown tool: ${name}`;
      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'error',
        durationMs,
        error: errMsg,
      });
      await recordInvocation('error', inputMeta, undefined, errMsg);
      throw new Error(errMsg);
    }

    if (!registered.allowedAgents.includes(ctx.agentRole)) {
      const durationMs = Date.now() - start;
      const inputMeta = summarizeInputMetadata(rawInput);
      const msg = `Agent "${ctx.agentRole}" is not permitted to call tool "${name}".`;
      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'denied',
        durationMs,
        error: msg,
      });
      await recordInvocation('denied', inputMeta, undefined, msg);
      throw new PermissionDeniedError(msg, {
        agentRole: ctx.agentRole,
        toolName: name,
        allowedAgents: registered.allowedAgents,
      });
    }

    try {
      const parsed = registered.inputSchema.parse(rawInput);
      const result = await registered.execute(parsed, ctx);
      const durationMs = Date.now() - start;
      const inputMeta = summarizeInputMetadata(parsed);

      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'success',
        durationMs,
      });
      await recordInvocation('success', inputMeta, result);
      return result;
    } catch (error) {
      const durationMs = Date.now() - start;
      const errMsg = error instanceof Error ? error.message : String(error);
      const inputMeta = summarizeInputMetadata(rawInput);
      this.recordAudit({
        timestamp: new Date().toISOString(),
        agentRole: ctx.agentRole,
        generationId: ctx.generationId,
        toolName: name,
        inputMetadata: inputMeta,
        status: 'error',
        durationMs,
        error: errMsg,
      });
      await recordInvocation('error', inputMeta, undefined, errMsg);
      throw error;
    }
  }

  toAISDKTools(ctx: ToolExecutionContext): Record<string, CoreTool> {
    const permitted = this.listForAgent(ctx.agentRole);
    const sdkTools: Record<string, CoreTool> = {};

    for (const entry of permitted) {
      sdkTools[entry.name] = aiTool({
        description: entry.description,
        parameters: entry.inputSchema,
        execute: async (input) => this.execute(entry.name, input, ctx),
      });
    }
    return sdkTools;
  }

  private recordAudit(entry: ToolAuditEntry): void {
    this.auditLog.push(entry);
    this.logger.info('Tool execution', {
      agentRole: entry.agentRole,
      generationId: entry.generationId,
      toolName: entry.toolName,
      status: entry.status,
      durationMs: entry.durationMs,
      ...(entry.error ? { error: entry.error } : {}),
    });
  }
}
