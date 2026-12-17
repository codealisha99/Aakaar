import type { QuestionnaireState } from './questionnaire/questionnaire-state';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

export class DiscoveryApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 20_000) });
  } catch {
    throw new DiscoveryApiError('We couldn’t reach Aakaar. Check your connection and try again.', 0);
  }
  const payload = (await res.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!res.ok || !payload) {
    throw new DiscoveryApiError(payload?.message ?? `Something went wrong (HTTP ${res.status}).`, res.status);
  }
  return payload;
}

export interface UploadResult {
  id: string;
  url: string;
  contentType: string;
  category: 'image' | 'pdf';
  sizeBytes: number;
}

export function uploadFile(file: Blob, fileName: string): Promise<UploadResult> {
  return call<UploadResult>('/uploads', {
    method: 'POST',
    body: file,
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(fileName) },
    timeoutMs: 60_000,
  });
}

/** Storage key from an upload URL (…/uploads/<id>/<name>). */
export const storageKeyFromUrl = (url: string): string => new URL(url).pathname.replace(/^\//, '');

export interface ImportedDetails {
  businessName?: string;
  description?: string;
  phone?: string;
  email?: string;
  address?: string;
  hours?: string;
  socialLinks: string[];
  imageUrls: string[];
}

export function importWebsite(url: string): Promise<{ sourceUrl: string; details: ImportedDetails }> {
  return call('/discovery/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
}

export async function fetchFollowUps(input: {
  questionTitle: string;
  answer: string;
  businessName?: string;
  industry?: string;
}): Promise<string[]> {
  try {
    const res = await call<{ followUps: string[] }>('/discovery/follow-ups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      timeoutMs: 15_000,
    });
    return res.followUps;
  } catch {
    return []; // hints are optional
  }
}

export async function transcribeAudio(audio: Blob, language?: 'en' | 'hi'): Promise<string> {
  const res = await call<{ text: string }>(`/discovery/transcribe${language ? `?lang=${language}` : ''}`, {
    method: 'POST',
    body: audio,
    headers: { 'Content-Type': audio.type || 'audio/webm' },
    timeoutMs: 70_000,
  });
  return res.text;
}

export function saveRemoteDraft(id: string, state: QuestionnaireState): Promise<{ savedAt: string }> {
  return call(`/discovery/drafts/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ savedAt: new Date().toISOString(), state }),
  });
}

export async function loadRemoteDraft(id: string): Promise<QuestionnaireState | null> {
  try {
    const res = await call<{ state: QuestionnaireState }>(`/discovery/drafts/${id}`);
    return res.state;
  } catch (err) {
    if (err instanceof DiscoveryApiError && err.status === 404) return null;
    throw err;
  }
}

/** 128-bit random, URL-safe id: the link itself is the key to the draft. */
export function newDraftId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function deleteRemoteDraft(id: string): Promise<void> {
  await fetch(`${API_URL}/discovery/drafts/${id}`, { method: 'DELETE' }).catch(() => undefined);
}
