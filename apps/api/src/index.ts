import type { ExecutionContext } from '@cloudflare/workers-types';
import { createNeonDb, InMemoryAakaarRepository, PostgresAakaarRepository } from '@aakaar/database';
import { createApiApp } from './app.js';

export interface WorkerEnv {
  DATABASE_URL?: string;
}

const fallbackRepo = new InMemoryAakaarRepository();

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext) {
    const repository = env.DATABASE_URL
      ? new PostgresAakaarRepository(createNeonDb(env.DATABASE_URL))
      : fallbackRepo;

    const app = createApiApp({
      repository,
      triggerWorkflow: async ({ generationId }) => {
        // In Cloudflare Workers, bind a Workflow (`env.GENERATION_WORKFLOW.create(...)`)
        // or dispatch to the hosted workflow/sandbox orchestrator.
        console.log(`Workflow queued for generation ${generationId}`);
      },
    });

    return app.fetch(request, env, ctx);
  },
};
