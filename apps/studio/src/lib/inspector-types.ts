export interface GenerationListItem {
  id: string;
  projectId: string;
  projectName: string;
  status: string;
  executionMode: 'simulation' | 'live';
  agentRunCount: number;
  previewUrl?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface AgentRunView {
  id: string;
  generationId: string;
  taskId?: string;
  dependsOn: string[];
  agentId?: string;
  agentRole: 'orchestrator' | 'designer' | 'builder' | 'qa';
  modelId: string;
  executionMode: 'simulation' | 'live';
  status: 'running' | 'completed' | 'failed';
  decisionSummary?: string;
  inputSummary?: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  durationMs?: number;
  error?: string;
  startedAt: string;
  completedAt?: string;
}

export interface ToolInvocationView {
  id: string;
  generationId: string;
  agentRunId?: string;
  agentRole: string;
  toolName: string;
  inputArguments: Record<string, unknown>;
  status: 'success' | 'error' | 'denied';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  result?: unknown;
  error?: string;
}

export interface WorkflowTransitionView {
  id: string;
  fromStatus: string;
  toStatus: string;
  reason?: string;
  timestamp: string;
}

export interface FileArtifactView {
  id: string;
  path: string;
  storageKey?: string;
  checksum?: string;
  category: string;
  sizeBytes: number;
  contentType: string;
  createdByAgent: string;
  createdAt: string;
}

export interface GenerationInspectionPayload {
  generation: {
    id: string;
    projectId: string;
    status: string;
    repairAttempts: number;
    maxRepairAttempts: number;
    iterationCount: number;
    maxIterations: number;
    previewUrl?: string;
    errorMessage?: string;
    createdAt: string;
    updatedAt: string;
    completedAt?: string;
  };
  project: {
    id: string;
    name: string;
    businessSpec: Record<string, unknown>;
  } | null;
  executionMode: 'simulation' | 'live';
  totalDurationMs: number;
  agentRuns: AgentRunView[];
  toolInvocations: ToolInvocationView[];
  workflowTransitions: WorkflowTransitionView[];
  tasks: Array<{ id: string; title: string; assignedAgent: string; status: string }>;
  designSpec: Record<string, unknown> | null;
  qaReport: {
    status: string;
    summary: string;
    checksRun?: string[];
    issues: Array<{
      severity: string;
      category: string;
      description: string;
      affected_page: string;
      suggested_fix: string;
    }>;
  } | null;
  artifacts: FileArtifactView[];
  sandboxSession: {
    id: string;
    status: string;
    workspacePath: string;
    containerId?: string;
    destroyedAt?: string;
  } | null;
  previewStatus: {
    available: boolean;
    url?: string;
    mode?: 'live_container' | 'static_artifact' | 'none';
    sandboxStatus?: string;
    lastKnownUrl?: string;
    checkedAt: string;
  };
}

export async function fetchGenerationsList(
  apiUrl: string,
  fetchFn: typeof fetch = fetch
): Promise<GenerationListItem[]> {
  const res = await fetchFn(`${apiUrl}/generations`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch generations (${res.status})`);
  }
  const data = (await res.json()) as { generations: GenerationListItem[] };
  return data.generations;
}

export async function fetchGenerationInspection(
  apiUrl: string,
  generationId: string,
  fetchFn: typeof fetch = fetch
): Promise<GenerationInspectionPayload> {
  const res = await fetchFn(`${apiUrl}/generations/${generationId}/inspect`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Failed to load generation ${generationId} (${res.status})`);
  }
  return (await res.json()) as GenerationInspectionPayload;
}
