import type { ExecutionContext } from '@cloudflare/workers-types';
import { type Context, Hono, type Next } from 'hono';
import {
  createNeonDb,
  InMemoryAakaarRepository,
  InMemoryAuthStore,
  PostgresAuthStore,
  PostgresAakaarRepository,
  PostgresObjectStorageAdapter,
  type AakaarRepository,
} from '@aakaar/database/worker';
import { createApiApp } from './app.js';
import { createDiscoveryApp } from './discovery.js';

export interface WorkerEnv {
  AAKAAR_ENV?: string;
  AAKAAR_ALLOW_IN_MEMORY?: string;
  DATABASE_URL?: string;
  OPENROUTER_API_KEY?: string;
  BETTER_AUTH_SECRET?: string;
  TRUSTED_ORIGINS?: string;
  EXECUTION_RUNNER_URL?: string;
  EXECUTION_RUNNER_TOKEN?: string;
  AAKAAR_MAX_GENERATIONS_PER_HOUR?: string;
  /** Optional overrides for the discovery helpers (follow-up hints, speech-to-text). */
  AAKAAR_DISCOVERY_MODEL?: string;
  AAKAAR_TRANSCRIBE_MODEL?: string;
  /** Workers rate-limit binding for sign-up and sign-in (wrangler.toml [[ratelimits]]). */
  AUTH_RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export interface WorkerEnvValidation {
  valid: boolean;
  environment: string;
  databaseConfigured: boolean;
  openRouterConfigured: boolean;
  workflowRunnerConfigured: boolean;
  missingRequired: string[];
}

export function validateWorkerEnv(env: WorkerEnv): WorkerEnvValidation {
  const environment = env.AAKAAR_ENV ?? 'development';
  const databaseConfigured = Boolean(env.DATABASE_URL?.trim());
  const openRouterConfigured = Boolean(env.OPENROUTER_API_KEY?.trim());
  // Generations execute on the remote runner (apps/runner on Vercel: agents + Vercel Sandbox).
  const workflowRunnerConfigured = Boolean(
    env.EXECUTION_RUNNER_URL?.trim() && env.EXECUTION_RUNNER_TOKEN?.trim()
  );

  const missingRequired: string[] = [];
  if (!databaseConfigured && env.AAKAAR_ALLOW_IN_MEMORY !== 'true') {
    missingRequired.push('DATABASE_URL');
  }

  return {
    valid: missingRequired.length === 0,
    environment,
    databaseConfigured,
    openRouterConfigured,
    workflowRunnerConfigured,
    missingRequired,
  };
}

const testFallbackRepo = new InMemoryAakaarRepository();
const testFallbackAuth = new InMemoryAuthStore();

export function createWorkerApp(
  env: WorkerEnv,
  overrides?: { repository?: AakaarRepository }
): Hono {
  const envStatus = validateWorkerEnv(env);
  const workerApp = new Hono();

  workerApp.get('/health', (c) =>
    c.json({
      status: envStatus.valid ? 'ok' : 'degraded',
      service: 'aakaar-api',
      runtime: 'cloudflare-worker',
      environment: envStatus.environment,
      databaseConfigured: envStatus.databaseConfigured,
      openRouterConfigured: envStatus.openRouterConfigured,
      workflowRunnerConfigured: envStatus.workflowRunnerConfigured,
    })
  );

  workerApp.get('/ready', async (c) => {
    if (!envStatus.valid) {
      return c.json(
        {
          status: 'not_ready',
          error: 'CONFIGURATION_ERROR',
          missingRequired: envStatus.missingRequired,
        },
        503
      );
    }
    if (env.DATABASE_URL && !overrides?.repository) {
      try {
        const repo = new PostgresAakaarRepository(createNeonDb(env.DATABASE_URL));
        await repo.listGenerations();
      } catch (err) {
        return c.json(
          {
            status: 'not_ready',
            error: 'DATABASE_UNREACHABLE',
            message: err instanceof Error ? err.message : String(err),
          },
          503
        );
      }
    }
    return c.json({ status: 'ready', environment: envStatus.environment });
  });

  if (!envStatus.valid && !overrides?.repository) {
    workerApp.all('*', (c) =>
      c.json(
        {
          error: 'CONFIGURATION_ERROR',
          message: `Worker environment is missing required bindings: ${envStatus.missingRequired.join(', ')}.`,
          missingRequired: envStatus.missingRequired,
        },
        503
      )
    );
    return workerApp;
  }

  const unavailableMessage =
    'Generation execution is not enabled in this Cloudflare Worker yet (remote execution runner and Cloudflare Workflow are pending Phase 4/5).';

  // In Worker mode, fail explicitly before any DB writes until Phase 4/5 remote
  // workflow & sandbox execution are connected.
  if (!envStatus.workflowRunnerConfigured) {
    workerApp.post('/generations', (c) =>
      c.json(
        {
          error: 'WORKFLOW_UNAVAILABLE',
          message: unavailableMessage,
        },
        503
      )
    );
  }

  const repository =
    overrides?.repository ??
    (env.DATABASE_URL
      ? new PostgresAakaarRepository(createNeonDb(env.DATABASE_URL))
      : testFallbackRepo);

  const maxPerHour = Number.parseInt(env.AAKAAR_MAX_GENERATIONS_PER_HOUR ?? '20', 10);
  // No auth yet: a global hourly cap keeps anonymous traffic from draining the LLM budget.
  // ponytail: scans all generations; replace with per-user limits once Better Auth lands.
  const capGenerationsPerHour = async (c: Context, next: Next) => {
    const since = Date.now() - 60 * 60 * 1000;
    const recent = (await repository.listGenerations()).filter(
      (g) => new Date(g.createdAt).getTime() >= since
    ).length;
    if (recent >= maxPerHour) {
      return c.json(
        { error: 'RATE_LIMITED', message: 'Generation limit reached for this hour. Try again later.' },
        429
      );
    }
    return next();
  };
  if (envStatus.workflowRunnerConfigured) {
    workerApp.post('/generations', capGenerationsPerHour);
    workerApp.post('/generations/:id/revisions', capGenerationsPerHour);
  }

  const callRunner = (path: string, body: unknown, timeoutMs: number) =>
    fetch(`${env.EXECUTION_RUNNER_URL!.replace(/\/+$/, '')}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.EXECUTION_RUNNER_TOKEN}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

  const storage = env.DATABASE_URL ? new PostgresObjectStorageAdapter(env.DATABASE_URL) : undefined;
  workerApp.route(
    '/',
    createDiscoveryApp({
      storage,
      openRouterApiKey: env.OPENROUTER_API_KEY?.trim() || undefined,
      followUpModel: env.AAKAAR_DISCOVERY_MODEL,
      transcriptionModel: env.AAKAAR_TRANSCRIBE_MODEL,
    })
  );

  const apiApp = createApiApp({
    repository,
    storage,
    authStore: env.DATABASE_URL ? new PostgresAuthStore(createNeonDb(env.DATABASE_URL)) : testFallbackAuth,
    allowAuthAttempt: env.AUTH_RATE_LIMITER
      ? async (c) => {
          const ip = c.req.header('CF-Connecting-IP') ?? 'unknown';
          return (await env.AUTH_RATE_LIMITER!.limit({ key: ip })).success;
        }
      : undefined,
    isWorkflowAvailable: () => envStatus.workflowRunnerConfigured,
    workflowUnavailableReason: unavailableMessage,
    triggerWorkflow: async ({ generationId, projectId, goal, revision }) => {
      if (!envStatus.workflowRunnerConfigured) throw new Error(unavailableMessage);
      const res = await callRunner('/api/run', { generationId, projectId, goal, revision }, 30_000);
      if (!res.ok) {
        throw new Error(`Execution runner rejected generation (${res.status}): ${await res.text()}`);
      }
    },
    fetchSuggestions: envStatus.workflowRunnerConfigured
      ? (generationId) => callRunner('/api/suggest', { generationId }, 60_000)
      : undefined,
  });

  workerApp.route('/', apiApp);
  return workerApp;
}

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext) {
    const app = createWorkerApp(env);
    return app.fetch(request, env, ctx);
  },
};
