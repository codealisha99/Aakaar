import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createOpenRouterClient } from '@aakaar/ai';
import { ConsoleLogger } from '@aakaar/shared';
import {
  FilesystemObjectStorageAdapter,
  InMemoryAakaarRepository,
} from '../../packages/database/src/index.js';
import {
  DockerSandboxProvider,
  SandboxManager,
} from '../../packages/sandbox/src/index.js';
import {
  createDefaultToolRegistry,
  PlaywrightBrowserController,
} from '../../packages/tools/src/index.js';
import { GenerationWorkflowRunner } from '../../packages/workflow/src/index.js';
import { createApiApp } from '../../apps/api/src/app.js';
import { createSimulationModelsForSpec } from '../../apps/api/src/simulation-models.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'aakaar-e2e-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('End-to-End Delivery, Docker Retention & Static Preview Fallback', () => {
  it('completes POST /generations -> workflow -> retained Docker preview -> static artifact fallback -> rejects missing OpenRouter key in live mode', async () => {
    const logger = new ConsoleLogger('E2EDeliveryTest');
    const repository = new InMemoryAakaarRepository();
    const storageDir = await makeTempDir();
    const storage = new FilesystemObjectStorageAdapter(storageDir);
    const dockerProvider = new DockerSandboxProvider();
    await dockerProvider.checkAvailability();
    const sandboxManager = new SandboxManager(dockerProvider, logger);
    const toolRegistry = createDefaultToolRegistry(logger);
    const browserController = new PlaywrightBrowserController(path.join(storageDir, 'shots'));

    let activeGenId = '';
    const app = createApiApp({
      repository,
      storage,
      sandboxManager,
      triggerWorkflow: async ({ generationId, projectId, goal, mode }) => {
        const project = await repository.getProject(projectId);
        if (!project) throw new Error(`Missing project ${projectId}`);
        if ((mode ?? 'live') === 'live') {
          createOpenRouterClient({ env: {} }); // Throws ConfigurationError when OPENROUTER_API_KEY is missing
        }
        const runner = new GenerationWorkflowRunner({
          repository,
          toolRegistry,
          sandboxManager,
          browserController,
          storage,
          models: createSimulationModelsForSpec(project.businessSpec, goal),
          logger,
        });
        await runner.run({
          generationId,
          projectId,
          goal,
          retainSandboxOnSuccess: true,
        });
      },
    });

    try {
      // 1. Live mode without OPENROUTER_API_KEY must fail explicitly (never fall back to mock)
      const liveRes = await app.request('http://127.0.0.1:8787/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: 'Live Missing Key Test',
          mode: 'live',
          businessSpec: {
            businessName: 'Live Missing Key Test',
            industry: 'Bakery',
            description: 'Test',
            targetAudience: 'All',
            brandTone: 'Warm',
            productsOrServices: [{ name: 'Loaf', description: 'Bread' }],
          },
        }),
      });
      expect(liveRes.status).toBe(202);
      const liveBody = (await liveRes.json()) as { generationId: string };
      await new Promise((r) => setTimeout(r, 150));
      const failedLive = await repository.getGeneration(liveBody.generationId);
      expect(failedLive?.status).toBe('failed');
      expect(failedLive?.errorMessage).toContain('OPENROUTER_API_KEY');

      // 2. Explicit simulation mode runs full Morrow & Crumb generation + Docker + Playwright QA
      const simRes = await app.request('http://127.0.0.1:8787/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: 'Morrow & Crumb',
          mode: 'simulation',
          goal: 'Create a complete website for Morrow & Crumb',
          businessSpec: {
            businessName: 'Morrow & Crumb',
            industry: 'Artisan bakery',
            description: 'Contemporary artisan bakery in Mysuru.',
            targetAudience: 'Local customers',
            brandTone: 'Warm and refined',
            productsOrServices: [
              { name: 'Country Sourdough', description: 'Naturally leavened loaf', price: 'INR 320' },
            ],
            pagesRequested: ['/', '/our-story', '/menu', '/contact'],
            brandColors: ['#FBF7F0', '#3B2314', '#B85D3B', '#6B705C', '#2B2623'],
          },
        }),
      });
      expect(simRes.status).toBe(202);
      const simBody = (await simRes.json()) as { generationId: string };
      activeGenId = simBody.generationId;

      // Poll until terminal
      let finalStatus = 'pending';
      let lastStatusPayload: { status: string; errorMessage?: string } = { status: 'pending' };
      for (let i = 0; i < 60; i++) {
        const stRes = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/status`);
        const stJson = (await stRes.json()) as { status: string; errorMessage?: string };
        lastStatusPayload = stJson;
        finalStatus = stJson.status;
        if (finalStatus === 'completed' || finalStatus === 'failed') break;
        await new Promise((r) => setTimeout(r, 300));
      }
      if (finalStatus !== 'completed') {
        throw new Error(`Simulation generation failed: ${lastStatusPayload.errorMessage}`);
      }
      expect(finalStatus).toBe('completed');

      // 3. Inspect confirms retained Docker live_container preview
      const inspect1Res = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/inspect`);
      const inspect1 = (await inspect1Res.json()) as {
        previewStatus: { available: boolean; mode: string; url?: string };
        artifacts: Array<{ path: string }>;
      };
      expect(inspect1.previewStatus.available).toBe(true);
      expect(inspect1.previewStatus.mode).toBe('live_container');
      expect(inspect1.previewStatus.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+/);
      expect(inspect1.artifacts.some((a) => a.path === 'workspace/index.html')).toBe(true);

      const liveHtmlRes = await fetch(inspect1.previewStatus.url!);
      expect(liveHtmlRes.status).toBe(200);
      const liveHtml = await liveHtmlRes.text();
      expect(liveHtml).toContain('Morrow &amp; Crumb');

      // 4. Stop & destroy Docker sandbox, then verify static_artifact fallback serves HTML + CSS + /menu
      const stopRes = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/sandbox/stop`, {
        method: 'POST',
      });
      expect(stopRes.status).toBe(200);

      const delRes = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/sandbox`, {
        method: 'DELETE',
      });
      expect(delRes.status).toBe(200);

      const inspect2Res = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/inspect`);
      const inspect2 = (await inspect2Res.json()) as {
        previewStatus: { available: boolean; mode: string; url?: string };
      };
      expect(inspect2.previewStatus.available).toBe(true);
      expect(inspect2.previewStatus.mode).toBe('static_artifact');
      expect(inspect2.previewStatus.url).toBe(`http://127.0.0.1:8787/generations/${activeGenId}/preview/`);

      const staticIndex = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/preview/`);
      expect(staticIndex.status).toBe(200);
      expect(await staticIndex.text()).toContain('Morrow &amp; Crumb');

      const staticCss = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/preview/styles.css`);
      expect(staticCss.status).toBe(200);
      expect(staticCss.headers.get('content-type')).toContain('text/css');

      const staticMenu = await app.request(`http://127.0.0.1:8787/generations/${activeGenId}/preview/menu`);
      expect(staticMenu.status).toBe(200);
      expect(await staticMenu.text()).toContain('Menu');

      // Path traversal must be blocked
      const traversalRes = await app.request(
        `http://127.0.0.1:8787/generations/${activeGenId}/preview/..%2F..%2Fetc%2Fpasswd`
      );
      expect(traversalRes.status).toBe(400);
    } finally {
      await browserController.close();
      if (activeGenId && sandboxManager.has(activeGenId)) {
        await sandboxManager.destroy(activeGenId);
      }
    }
  }, 60_000);
});
