import type { ExecutionContext } from '@cloudflare/workers-types';
import { Hono } from 'hono';
import {
  createNeonDb,
  InMemoryAakaarRepository,
  PostgresAakaarRepository,
  type AakaarRepository,
} from '@aakaar/database/worker';
import { createApiApp } from './app.js';

export interface WorkerEnv {
  AAKAAR_ENV?: string;
  AAKAAR_ALLOW_IN_MEMORY?: string;
  DATABASE_URL?: string;
  OPENROUTER_API_KEY?: string;
  BETTER_AUTH_SECRET?: string;
  TRUSTED_ORIGINS?: string;
  EXECUTION_RUNNER_URL?: string;
  EXECUTION_RUNNER_TOKEN?: string;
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
  // No remote workflow trigger is wired in the Worker runtime yet (pending Phase 4/5).
  // Do not advertise workflow execution as available merely because EXECUTION_RUNNER_URL is set.
  const workflowRunnerConfigured = false;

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

  const apiApp = createApiApp({
    repository,
    isWorkflowAvailable: () => envStatus.workflowRunnerConfigured,
    workflowUnavailableReason: unavailableMessage,
    triggerWorkflow: async () => {
      throw new Error(unavailableMessage);
    },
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
