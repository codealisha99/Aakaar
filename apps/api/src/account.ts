import { type Context, Hono, type Next } from 'hono';
import { z } from 'zod';
import type { AakaarRepository, AuthStore, UserAccount } from '@aakaar/database';
import type { Generation } from '@aakaar/shared';
import { hashPassword, hashToken, newSessionToken, verifyPassword } from './passwords.js';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Same cut-off app.ts uses: a run with no progress for this long is dead. */
const STALE_RUN_MS = 10 * 60 * 1000;
// Each claim costs up to 3 DB calls; Workers on the Free plan allow 50 subrequests per request.
const MAX_CLAIMS = 10;

const email = z.string().trim().toLowerCase().email('Enter a valid email address.').max(254);

export const SignUpSchema = z.object({
  name: z.string().trim().max(80).optional(),
  email,
  password: z.string().min(8, 'Use at least 8 characters for your password.').max(200),
});

export const SignInSchema = z.object({
  email,
  password: z.string().min(1).max(200),
});

const ClaimSchema = z.object({
  sites: z
    .array(z.object({ generationId: z.string().min(1).max(100), claimToken: z.string().regex(/^[0-9a-f]{64}$/) }))
    .max(MAX_CLAIMS),
});

/** The signed-in account for this request, or null. Never throws on a bad header. */
export async function resolveUser(c: Context, store: AuthStore): Promise<UserAccount | null> {
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return store.findSessionUser(await hashToken(token));
}

const publicUser = (u: UserAccount) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt });

export type SiteState = 'ready' | 'building' | 'failed';

function stateOf(builds: Generation[]): SiteState {
  const latest = builds[builds.length - 1];
  const inProgress =
    latest &&
    latest.status !== 'completed' &&
    latest.status !== 'failed' &&
    Date.now() - new Date(latest.updatedAt).getTime() < STALE_RUN_MS;
  if (inProgress) return 'building';
  return builds.some((g) => g.status === 'completed') ? 'ready' : 'failed';
}

export async function buildDashboard(repository: AakaarRepository, user: UserAccount) {
  const [projects, generations] = await Promise.all([
    repository.listUserProjects(user.id),
    repository.listUserGenerations(user.id),
  ]);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const sites = projects.map((project) => {
    const builds = generations.filter((g) => g.projectId === project.id);
    const lastCompleted = [...builds].reverse().find((g) => g.status === 'completed');
    const shownId = project.currentGenerationId ?? lastCompleted?.id ?? null;
    const latest = builds[builds.length - 1];
    return {
      projectId: project.id,
      name: project.name,
      industry: project.businessSpec.industry ?? null,
      state: stateOf(builds),
      /** The version visitors see; null until one finishes. */
      liveGenerationId: shownId,
      /** Where "open" should take the owner: the newest build, so they can watch or fix it. */
      openGenerationId: latest?.id ?? shownId,
      versions: builds.filter((g) => g.status === 'completed').length,
      updatedAt: latest?.updatedAt ?? project.updatedAt,
    };
  });

  return {
    user: publicUser(user),
    usage: {
      websites: projects.length,
      builds: generations.filter((g) => !g.parentGenerationId).length,
      changes: generations.filter((g) => Boolean(g.parentGenerationId)).length,
      thisMonth: generations.filter((g) => new Date(g.createdAt) >= monthStart).length,
    },
    sites,
  };
}

export function createAccountApp(deps: {
  authStore: AuthStore;
  repository: AakaarRepository;
  allowAttempt?: (c: Context) => Promise<boolean>;
}): Hono {
  const app = new Hono();
  const { authStore, repository, allowAttempt } = deps;

  // Password guessing is limited per caller before any hashing work is done.
  const throttle = async (c: Context, next: Next) => {
    if (allowAttempt && !(await allowAttempt(c))) {
      return c.json(
        { error: 'RATE_LIMITED', message: 'Too many attempts. Wait a minute, then try again.' },
        429
      );
    }
    return next();
  };
  app.use('/auth/signup', throttle);
  app.use('/auth/login', throttle);

  const invalid = (c: Context, issues: z.ZodIssue[]) =>
    c.json({ error: 'VALIDATION_ERROR', message: issues[0]?.message ?? 'Check the form and try again.' }, 400);

  const startSession = async (c: Context, user: UserAccount, status: 200 | 201) => {
    const { token, tokenHash } = await newSessionToken();
    await authStore.createSession(tokenHash, user.id, new Date(Date.now() + SESSION_TTL_MS));
    return c.json({ token, user: publicUser(user) }, status);
  };

  app.post('/auth/signup', async (c) => {
    const parsed = SignUpSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return invalid(c, parsed.error.issues);
    const { name, email: address, password } = parsed.data;
    const user = await authStore.createUser({
      email: address,
      name: name || null,
      passwordHash: await hashPassword(password),
    });
    if (!user) {
      return c.json({ error: 'EMAIL_TAKEN', message: 'An account with this email already exists. Try signing in.' }, 409);
    }
    return startSession(c, user, 201);
  });

  app.post('/auth/login', async (c) => {
    const parsed = SignInSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return invalid(c, parsed.error.issues);
    const user = await authStore.findUserByEmail(parsed.data.email);
    // Hash even for unknown emails so response time does not reveal which emails exist.
    const ok = user
      ? await verifyPassword(parsed.data.password, user.passwordHash)
      : (await hashPassword(parsed.data.password), false);
    if (!user || !ok) {
      return c.json({ error: 'INVALID_CREDENTIALS', message: 'That email and password do not match.' }, 401);
    }
    return startSession(c, user, 200);
  });

  app.post('/auth/logout', async (c) => {
    const token = (c.req.header('Authorization') ?? '').replace(/^Bearer /, '').trim();
    if (token) await authStore.deleteSession(await hashToken(token));
    return c.json({ ok: true });
  });

  const signedIn = (c: Context) => resolveUser(c, authStore);
  const unauthorized = (c: Context) =>
    c.json({ error: 'UNAUTHORIZED', message: 'Please sign in again.' }, 401);

  app.get('/auth/me', async (c) => {
    const user = await signedIn(c);
    return user ? c.json({ user: publicUser(user) }) : unauthorized(c);
  });

  app.get('/me/dashboard', async (c) => {
    const user = await signedIn(c);
    return user ? c.json(await buildDashboard(repository, user)) : unauthorized(c);
  });

  /** Attaches sites built before signing in (their ids were kept in the browser) to this account. */
  app.post('/me/claim', async (c) => {
    const user = await signedIn(c);
    if (!user) return unauthorized(c);
    const parsed = ClaimSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return invalid(c, parsed.error.issues);
    let claimed = 0;
    for (const site of parsed.data.sites) {
      const gen = await repository.getGeneration(site.generationId);
      if (gen && (await repository.claimProject(gen.projectId, user.id, await hashToken(site.claimToken)))) claimed++;
    }
    return c.json({ claimed });
  });

  return app;
}
