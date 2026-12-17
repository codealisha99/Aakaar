'use client';

import { useEffect, useState } from 'react';

// Not imported from site-api: site-api imports this module for authHeaders.
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

const TOKEN_KEY = 'aakaar.session';
/** Sites built while signed out, so they can join the account after sign-up. */
const UNCLAIMED_KEY = 'aakaar.unclaimed';

export interface AccountUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export type SiteState = 'ready' | 'building' | 'failed';

export interface DashboardSite {
  projectId: string;
  name: string;
  industry: string | null;
  state: SiteState;
  liveGenerationId: string | null;
  openGenerationId: string | null;
  versions: number;
  updatedAt: string;
}

export interface Dashboard {
  user: AccountUser;
  usage: { websites: number; builds: number; changes: number; thisMonth: number };
  sites: DashboardSite[];
}

export class AccountError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

const readStore = (key: string) => (typeof window === 'undefined' ? null : window.localStorage.getItem(key));

export const getToken = () => readStore(TOKEN_KEY);

/** Headers that attach the session, if there is one. */
export function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new AccountError('We could not reach Aakaar. Check your internet connection and try again.', null);
  }
  const payload = (await res.json().catch(() => null)) as ({ message?: string } & T) | null;
  if (!res.ok || !payload) {
    if (res.status === 401 && path !== '/auth/login') window.localStorage.removeItem(TOKEN_KEY);
    throw new AccountError(payload?.message ?? 'Something went wrong. Please try again.', res.status);
  }
  return payload;
}

interface UnclaimedSite {
  generationId: string;
  claimToken: string;
}

/** Sites kept from before this change were bare ids without a token; they can no longer be claimed. */
function readUnclaimed(): UnclaimedSite[] {
  try {
    const parsed: unknown = JSON.parse(readStore(UNCLAIMED_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter(
          (s): s is UnclaimedSite =>
            typeof s?.generationId === 'string' && typeof s?.claimToken === 'string',
        )
      : [];
  } catch {
    return [];
  }
}

export function rememberUnclaimedSite(generationId: string, claimToken: string | undefined) {
  if (getToken() || !claimToken) return;
  const sites = [...readUnclaimed(), { generationId, claimToken }].slice(-10);
  window.localStorage.setItem(UNCLAIMED_KEY, JSON.stringify(sites));
}

async function startSession(path: string, body: unknown): Promise<AccountUser> {
  const { token, user } = await call<{ token: string; user: AccountUser }>(path, body);
  window.localStorage.setItem(TOKEN_KEY, token);
  const unclaimed = readUnclaimed();
  if (unclaimed.length === 0) {
    window.localStorage.removeItem(UNCLAIMED_KEY);
  } else {
    // Best effort: a failed claim must not block signing in; the sites stay for the next try.
    await call('/me/claim', { sites: unclaimed })
      .then(() => window.localStorage.removeItem(UNCLAIMED_KEY))
      .catch(() => undefined);
  }
  return user;
}

export const signUp = (input: { name: string; email: string; password: string }) =>
  startSession('/auth/signup', input);

export const signIn = (input: { email: string; password: string }) => startSession('/auth/login', input);

export async function signOut() {
  await call('/auth/logout', {}).catch(() => undefined);
  window.localStorage.removeItem(TOKEN_KEY);
}

export const getDashboard = () => call<Dashboard>('/me/dashboard');

/** Whether this browser holds a session. Undefined until mounted, to avoid a hydration flash. */
export function useHasSession(): boolean | undefined {
  const [has, setHas] = useState<boolean>();
  useEffect(() => setHas(Boolean(getToken())), []);
  return has;
}
