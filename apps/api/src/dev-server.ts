import { serve } from '@hono/node-server';
import {
  createOpenRouterClient,
  DEFAULT_COST_FIRST_MODEL_ID,
  DevelopmentSpendingTracker,
  getDefaultDevelopmentSpendingPath,
  MODEL_PRICING_REGISTRY,
  ModelExecutionService,
} from '@aakaar/ai';
import {
  createNeonDb,
  FileAakaarRepository,
  FilesystemObjectStorageAdapter,
  InMemoryAuthStore,
  loadRootEnv,
  PostgresAakaarRepository,
  PostgresAuthStore,
} from '@aakaar/database';
import { DockerSandboxProvider, SandboxManager } from '@aakaar/sandbox';
import { ConsoleLogger } from '@aakaar/shared';
import { createDefaultToolRegistry, PlaywrightBrowserController } from '@aakaar/tools';
import { GenerationWorkflowRunner } from '@aakaar/workflow';
import { Hono } from 'hono';
import { createApiApp } from './app.js';
import { createDiscoveryApp } from './discovery.js';
import { createSimulationModelsForSpec } from './simulation-models.js';

loadRootEnv();

const port = Number.parseInt(process.env.PORT ?? '8787', 10);
const logger = new ConsoleLogger('AakaarAPI');
const repository = process.env.DATABASE_URL
  ? new PostgresAakaarRepository(createNeonDb(process.env.DATABASE_URL))
  : new FileAakaarRepository();
const authStore = process.env.DATABASE_URL
  ? new PostgresAuthStore(createNeonDb(process.env.DATABASE_URL))
  : new InMemoryAuthStore();
const storage = new FilesystemObjectStorageAdapter();
const dockerProvider = new DockerSandboxProvider();
const sandboxManager = new SandboxManager(dockerProvider, logger);
const toolRegistry = createDefaultToolRegistry(logger);
const developmentBudget = new DevelopmentSpendingTracker({
  persistencePath: getDefaultDevelopmentSpendingPath(),
});

const app = createApiApp({
  repository,
  storage,
  authStore,
  sandboxManager,
  triggerWorkflow: async ({ generationId, projectId, goal, mode, revision }) => {
    const effectiveMode = mode ?? (process.env.AAKAAR_MODE === 'simulation' ? 'simulation' : 'live');
    const project = await repository.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    const browserController = new PlaywrightBrowserController();
    try {
      const models =
        effectiveMode === 'simulation'
          ? createSimulationModelsForSpec(project.businessSpec, goal)
          : undefined;
      const defaultPricing = MODEL_PRICING_REGISTRY[DEFAULT_COST_FIRST_MODEL_ID];
      const modelProvider =
        effectiveMode === 'live'
          ? createOpenRouterClient({
              providerRouting: defaultPricing
                ? {
                    maxPrice: {
                      prompt: defaultPricing.inputUsdPerMillion,
                      completion: defaultPricing.outputUsdPerMillion,
                    },
                    allowFallbacks: true,
                  }
                : undefined,
            })
          : undefined;
      const modelExecutionService = new ModelExecutionService({
        defaultProvider: modelProvider,
        logger,
      });

      const runner = new GenerationWorkflowRunner({
        repository,
        toolRegistry,
        sandboxManager,
        browserController,
        storage,
        modelProvider,
        modelExecutionService,
        developmentBudget,
        models,
        logger,
      });

      await runner.run({
        generationId,
        projectId,
        goal,
        revision,
        retainSandboxOnSuccess: true,
      });
    } finally {
      await browserController.close();
    }
  },
});

console.log(`Aakaar API listening on http://localhost:${port}`);
if (repository instanceof FileAakaarRepository) {
  console.log(`Using FileAakaarRepository: ${repository.filePath}`);
}
console.log(`Using FilesystemObjectStorageAdapter: ${storage.rootDir}`);
// Discovery helpers (uploads, website import, hints, voice, cross-device drafts) are mounted before the main API.
const root = new Hono();
root.route(
  '/',
  createDiscoveryApp({
    storage,
    openRouterApiKey: process.env.OPENROUTER_API_KEY?.trim() || undefined,
    followUpModel: process.env.AAKAAR_DISCOVERY_MODEL,
    transcriptionModel: process.env.AAKAAR_TRANSCRIBE_MODEL,
  })
);
root.route('/', app);

serve({ fetch: root.fetch, port });
