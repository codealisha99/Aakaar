import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  createOpenRouterClient,
  DEFAULT_COST_FIRST_MODEL_ID,
  DevelopmentSpendingTracker,
  MODEL_PRICING_REGISTRY,
  ModelExecutionService,
} from '@aakaar/ai';
import {
  createNeonDb,
  PostgresAakaarRepository,
  PostgresObjectStorageAdapter,
} from '@aakaar/database';
import { SandboxManager, VercelSandboxProvider } from '@aakaar/sandbox';
import { ConsoleLogger } from '@aakaar/shared';
import { createDefaultToolRegistry } from '@aakaar/tools';
import { GenerationWorkflowRunner } from '@aakaar/workflow';

export const RunRequestSchema = z.object({
  generationId: z.string().min(1).max(64),
  projectId: z.string().min(1).max(64),
  goal: z.string().max(4000).optional(),
  revision: z
    .object({
      parentGenerationId: z.string().min(1).max(64),
      instructions: z.string().min(1).max(4000),
    })
    .optional(),
});
export type RunRequest = z.infer<typeof RunRequestSchema>;

export function isAuthorized(header: string | null, token: string | undefined): boolean {
  if (!token || !header?.startsWith('Bearer ')) return false;
  const given = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Runs one generation end to end: agents via OpenRouter, code in a Vercel Sandbox, state + artifacts in Neon. */
/** vercel.json maxDuration is 300s; leave ~50s to persist artifacts and clean up. */
const RUN_TIME_BUDGET_MS = 250_000;

export async function runGeneration(req: RunRequest): Promise<void> {
  const startedAt = Date.now();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not configured on the runner.');

  const logger = new ConsoleLogger('AakaarRunner');
  const repository = new PostgresAakaarRepository(createNeonDb(databaseUrl));
  const storage = new PostgresObjectStorageAdapter(databaseUrl);
  const sandboxManager = new SandboxManager(new VercelSandboxProvider(), logger);

  try {
    const pricing = MODEL_PRICING_REGISTRY[DEFAULT_COST_FIRST_MODEL_ID];
    const modelProvider = createOpenRouterClient({
      providerRouting: pricing
        ? {
            maxPrice: { prompt: pricing.inputUsdPerMillion, completion: pricing.outputUsdPerMillion },
            allowFallbacks: true,
          }
        : undefined,
    });

    const runner = new GenerationWorkflowRunner({
      repository,
      toolRegistry: createDefaultToolRegistry(logger),
      sandboxManager,
      // ponytail: no Playwright in serverless; QA relies on LLM review + build validation. Add a remote browser (Browserbase/CF Browser Rendering) for visual QA.
      browserController: undefined,
      storage,
      modelProvider,
      modelExecutionService: new ModelExecutionService({ defaultProvider: modelProvider, logger }),
      // ponytail: per-invocation spend ceiling (not global across runs); persist to Neon if a global cap is needed.
      developmentBudget: new DevelopmentSpendingTracker(),
      logger,
    });

    await runner.run({ ...req, retainSandboxOnSuccess: false, deadlineAt: startedAt + RUN_TIME_BUDGET_MS });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Generation run failed', { generationId: req.generationId, message });
    const current = await repository.getGeneration(req.generationId).catch(() => null);
    if (current && current.status !== 'completed' && current.status !== 'failed') {
      await repository
        .updateGenerationStatus(req.generationId, 'failed', {
          errorMessage: message,
          executionStatus: 'failed',
          validationStatus: 'failed',
        })
        .catch(() => undefined);
    }
  } finally {
    if (sandboxManager.has(req.generationId)) {
      await sandboxManager.destroy(req.generationId).catch(() => undefined);
    }
  }
}
