import { authHeaders } from './account';
import type { GenerationInspectionPayload } from './inspector-types';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

export type { GenerationInspectionPayload };

/** `GET /generations/:id/status` */
export interface GenerationStatusPayload {
  generationId: string;
  status: string;
  iterationCount: number;
  maxIterations: number;
  repairAttempts: number;
  maxRepairAttempts: number;
  previewUrl?: string;
  errorMessage?: string;
  updatedAt: string;
}

/** Entry of `GET /projects/:projectId/versions`. */
export interface SiteVersion {
  generationId: string;
  version: number;
  status: string;
  createdAt: string;
  completedAt: string | null;
  parentGenerationId: string | null;
  revisionRequest: string | null;
  isCurrent: boolean;
  previewUrl: string | null;
}

/** `GET /projects/:projectId/versions` */
export interface SiteVersionsPayload {
  projectId: string;
  projectName: string;
  currentGenerationId: string | null;
  versions: SiteVersion[];
}

/** `POST /generations/:id/revisions` (202) */
export interface RevisionAccepted {
  generationId: string;
  projectId: string;
  parentGenerationId: string;
  status: string;
}

/** `POST /projects/:projectId/current` (200) */
export interface CurrentVersionPayload {
  projectId: string;
  currentGenerationId: string;
}

export interface SiteQuestion {
  id: string;
  question: string;
  why: string;
  options: string[];
  allowFreeText: boolean;
}

/** `GET /generations/:id/suggestions` */
export interface SuggestionsPayload {
  generationId: string;
  questions: SiteQuestion[];
}

export type RevisionSource = 'prompt' | 'guided';

export type SiteApiErrorKind =
  'rate_limited' | 'conflict' | 'unavailable' | 'not_found' | 'locked' | 'network' | 'http';

export class SiteApiError extends Error {
  kind: SiteApiErrorKind;
  status: number | null;

  constructor(kind: SiteApiErrorKind, status: number | null, message: string) {
    super(message);
    this.name = 'SiteApiError';
    this.kind = kind;
    this.status = status;
  }
}

function kindForStatus(status: number): SiteApiErrorKind {
  if (status === 429) return 'rate_limited';
  if (status === 409) return 'conflict';
  if (status === 503) return 'unavailable';
  if (status === 404) return 'not_found';
  if (status === 401 || status === 403) return 'locked';
  return 'http';
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      cache: 'no-store',
      ...init,
      headers: { ...authHeaders(), ...(init.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new SiteApiError('network', null, 'Could not reach Aakaar.');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new SiteApiError(
      kindForStatus(res.status),
      res.status,
      body?.message ?? `Request failed (HTTP ${res.status}).`,
    );
  }
  return (await res.json()) as T;
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function getInspection(generationId: string): Promise<GenerationInspectionPayload> {
  return request(`/generations/${encodeURIComponent(generationId)}/inspect`);
}

export function getGenerationStatus(generationId: string): Promise<GenerationStatusPayload> {
  return request(`/generations/${encodeURIComponent(generationId)}/status`);
}

export function getVersions(projectId: string): Promise<SiteVersionsPayload> {
  return request(`/projects/${encodeURIComponent(projectId)}/versions`);
}

export function setCurrentVersion(
  projectId: string,
  generationId: string,
): Promise<CurrentVersionPayload> {
  return request(`/projects/${encodeURIComponent(projectId)}/current`, postJson({ generationId }));
}

export function requestRevision(
  generationId: string,
  instructions: string,
  source: RevisionSource,
): Promise<RevisionAccepted> {
  return request(
    `/generations/${encodeURIComponent(generationId)}/revisions`,
    postJson({ instructions, source }),
  );
}

export function getSuggestions(
  generationId: string,
  signal?: AbortSignal,
): Promise<SuggestionsPayload> {
  return request(`/generations/${encodeURIComponent(generationId)}/suggestions`, { signal });
}

/** `POST /generations/:id/edits` (201): a completed version built from direct edits. */
export interface ManualEditAccepted {
  generationId: string;
  projectId: string;
  parentGenerationId: string;
  status: string;
}

export interface ManualEditFile {
  path: string;
  content: string;
}

export function saveManualEdit(
  generationId: string,
  files: ManualEditFile[],
  summary: string,
): Promise<ManualEditAccepted> {
  return request(
    `/generations/${encodeURIComponent(generationId)}/edits`,
    postJson({ files, summary }),
  );
}

/** Raw bytes of a workspace file, served as text. */
export function artifactUrlFor(generationId: string, artifactPath: string): string {
  return `${API_URL}/generations/${encodeURIComponent(generationId)}/artifact?path=${encodeURIComponent(artifactPath)}`;
}

export function previewUrlFor(generationId: string): string {
  return `${API_URL}/generations/${encodeURIComponent(generationId)}/preview/`;
}

export function archiveUrlFor(generationId: string): string {
  return `${API_URL}/generations/${encodeURIComponent(generationId)}/archive`;
}
