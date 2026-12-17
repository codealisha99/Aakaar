import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import {
  AakaarError,
  BusinessSpecificationSchema,
  NotFoundError,
  type ObjectStorageAdapter,
} from '@aakaar/shared';
import type { AakaarRepository } from '@aakaar/database';
import type { SandboxManager } from '@aakaar/sandbox';
import { buildZipArchive } from './zip.js';

export const CreateGenerationRequestSchema = z.object({
  projectName: z.string().min(1),
  businessSpec: BusinessSpecificationSchema,
  goal: z.string().optional(),
  mode: z.enum(['live', 'simulation']).optional(),
});

export interface ApiDependencies {
  repository: AakaarRepository;
  storage?: ObjectStorageAdapter;
  sandboxManager?: SandboxManager;
  triggerWorkflow: (params: {
    generationId: string;
    projectId: string;
    goal?: string;
    mode?: 'live' | 'simulation';
  }) => Promise<void>;
  isWorkflowAvailable?: () => boolean;
  workflowUnavailableReason?: string;
  checkPreviewAvailable?: (url: string) => Promise<boolean>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function resolvePreviewContentType(artifactPath: string, storedType?: string): string {
  const dot = artifactPath.lastIndexOf('.');
  const ext = dot >= 0 ? artifactPath.slice(dot).toLowerCase() : '';
  return MIME_TYPES[ext] ?? storedType ?? 'application/octet-stream';
}

async function defaultCheckPreviewAvailable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(800) });
    return res.ok;
  } catch {
    return false;
  }
}

const LIST_LIMIT = 20;

export function createApiApp(deps: ApiDependencies): Hono {
  const app = new Hono();
  const activeWorkflows = new Set<string>();

  app.use('*', cors());

  app.get('/health', (c) => c.json({ status: 'ok', service: 'aakaar-api' }));

  app.get('/generations', async (c) => {
    // ponytail: 2 DB round-trips per row (each a Worker subrequest, 50 max on Free); cap rows until this becomes a join + pagination.
    const generations = (await deps.repository.listGenerations()).slice(0, LIST_LIMIT);
    const enriched = await Promise.all(
      generations.map(async (gen) => {
        const project = await deps.repository.getProject(gen.projectId);
        const agentRuns = await deps.repository.listAgentRuns(gen.id);
        const executionMode = agentRuns.some((r) => r.executionMode === 'simulation')
          ? 'simulation'
          : 'live';
        return {
          ...gen,
          projectName: project?.name ?? gen.projectId,
          executionMode,
          agentRunCount: agentRuns.length,
        };
      })
    );
    return c.json({ generations: enriched });
  });

  app.post('/generations', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = CreateGenerationRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'Invalid generation request payload.',
          issues: parsed.error.issues,
        },
        400
      );
    }

    if (deps.isWorkflowAvailable && !deps.isWorkflowAvailable()) {
      return c.json(
        {
          error: 'WORKFLOW_UNAVAILABLE',
          message:
            deps.workflowUnavailableReason ??
            'Generation execution is not configured in this runtime.',
        },
        503
      );
    }

    const project = await deps.repository.createProject({
      name: parsed.data.projectName,
      businessSpec: parsed.data.businessSpec,
    });

    const generation = await deps.repository.createGeneration({
      projectId: project.id,
      goal: parsed.data.goal,
    });

    if (!activeWorkflows.has(generation.id)) {
      activeWorkflows.add(generation.id);
      const workflowPromise = deps
        .triggerWorkflow({
          generationId: generation.id,
          projectId: project.id,
          goal: parsed.data.goal,
          mode: parsed.data.mode,
        })
        .catch(async (err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.error('Background generation workflow error:', err);
          const cur = await deps.repository.getGeneration(generation.id);
          if (cur && cur.status !== 'completed' && cur.status !== 'failed') {
            await deps.repository.updateGenerationStatus(generation.id, 'failed', {
              errorMessage: msg,
              executionStatus: 'failed',
              validationStatus: 'failed',
            });
          }
        })
        .finally(() => {
          activeWorkflows.delete(generation.id);
        });

      // Use Cloudflare Workers waitUntil if available; otherwise detach safely
      try {
        c.executionCtx.waitUntil(workflowPromise);
      } catch {
        // Detached background promise in Node dev server
      }
    }

    return c.json(
      {
        generationId: generation.id,
        projectId: project.id,
        status: generation.status,
        mode: parsed.data.mode ?? 'live',
      },
      202
    );
  });

  app.get('/generations/:id', async (c) => {
    const id = c.req.param('id');
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    const project = await deps.repository.getProject(generation.projectId);
    const designSpec = await deps.repository.getDesignSpecification(id);
    const qaReport = await deps.repository.getQAReport(id);

    return c.json({
      generation,
      project,
      designSpec,
      qaReport,
    });
  });

  app.get('/generations/:id/status', async (c) => {
    const id = c.req.param('id');
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    return c.json({
      generationId: generation.id,
      status: generation.status,
      iterationCount: generation.iterationCount,
      maxIterations: generation.maxIterations,
      repairAttempts: generation.repairAttempts,
      maxRepairAttempts: generation.maxRepairAttempts,
      previewUrl: generation.previewUrl,
      errorMessage: generation.errorMessage,
      updatedAt: generation.updatedAt,
    });
  });

  app.get('/generations/:id/agents', async (c) => {
    const id = c.req.param('id');
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    const runs = await deps.repository.listAgentRuns(id);
    return c.json({ generationId: id, agentRuns: runs });
  });

  app.get('/generations/:id/tasks', async (c) => {
    const id = c.req.param('id');
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    const tasks = await deps.repository.listTasks(id);
    return c.json({ generationId: id, tasks });
  });

  app.get('/generations/:id/inspect', async (c) => {
    const id = c.req.param('id');
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    const [
      project,
      agentRuns,
      toolInvocations,
      workflowTransitions,
      tasks,
      designSpec,
      qaReport,
      artifacts,
      sandboxSession,
    ] = await Promise.all([
      deps.repository.getProject(generation.projectId),
      deps.repository.listAgentRuns(id),
      deps.repository.listToolInvocations(id),
      deps.repository.listWorkflowTransitions(id),
      deps.repository.listTasks(id),
      deps.repository.getDesignSpecification(id),
      deps.repository.getQAReport(id),
      deps.repository.listFileArtifacts(id),
      deps.repository.getSandboxSession(id),
    ]);

    const checker = deps.checkPreviewAvailable ?? defaultCheckPreviewAvailable;
    // A destroyed sandbox has no live preview, whatever URL was last recorded.
    const sandboxAlive = Boolean(sandboxSession) && sandboxSession?.status !== 'destroyed';
    const livePreviewAvailable =
      generation.previewUrl && sandboxAlive ? await checker(generation.previewUrl) : false;
    const hasStaticIndex =
      Boolean(deps.storage) &&
      artifacts.some((a) => a.path === 'workspace/index.html' && Boolean(a.storageKey));

    let previewMode: 'live_container' | 'static_artifact' | 'none' = 'none';
    let previewResolvedUrl: string | undefined;
    if (livePreviewAvailable && generation.previewUrl) {
      previewMode = 'live_container';
      previewResolvedUrl = generation.previewUrl;
    } else if (hasStaticIndex) {
      previewMode = 'static_artifact';
      const origin = new URL(c.req.url).origin;
      previewResolvedUrl = `${origin}/generations/${id}/preview/`;
    }

    const executionMode = agentRuns.some((r) => r.executionMode === 'simulation')
      ? 'simulation'
      : 'live';

    const startMs = new Date(generation.createdAt).getTime();
    const endMs = new Date(generation.completedAt ?? generation.updatedAt).getTime();

    return c.json({
      generation,
      project,
      executionMode,
      totalDurationMs: Math.max(0, endMs - startMs),
      agentRuns,
      toolInvocations,
      workflowTransitions,
      tasks,
      designSpec,
      qaReport,
      artifacts,
      sandboxSession,
      previewStatus: {
        available: previewMode !== 'none',
        url: previewResolvedUrl,
        mode: previewMode,
        sandboxStatus: sandboxSession?.status ?? 'none',
        lastKnownUrl: generation.previewUrl,
        checkedAt: new Date().toISOString(),
      },
    });
  });

  app.get('/generations/:id/artifact', async (c) => {
    const id = c.req.param('id');
    const artifactPath = c.req.query('path');
    if (!artifactPath) {
      return c.json({ error: 'VALIDATION_ERROR', message: 'Query parameter "path" is required.' }, 400);
    }
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    if (!deps.storage) {
      return c.json({ error: 'CONFIGURATION_ERROR', message: 'Artifact storage is not configured.' }, 500);
    }
    const artifacts = await deps.repository.listFileArtifacts(id);
    const match = artifacts.find((a) => a.path === artifactPath);
    if (!match || !match.storageKey) {
      throw new NotFoundError('FileArtifact', artifactPath);
    }
    const bytes = await deps.storage.getObject(match.storageKey);
    if (!bytes) {
      throw new NotFoundError('StoredObject', match.storageKey);
    }

    const headers: Record<string, string> = {
      'Content-Type': match.contentType || 'application/octet-stream',
    };
    if (c.req.query('download') === '1') {
      const fileName = match.path.split('/').pop() ?? 'artifact';
      headers['Content-Disposition'] = `attachment; filename="${fileName}"`;
    }
    return new Response(Buffer.from(bytes), { status: 200, headers });
  });

  const handleStaticPreview = async (id: string, rawSubpath: string) => {
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    if (!deps.storage) {
      return new Response('Artifact storage is not configured.', { status: 500 });
    }
    if (rawSubpath.includes('..') || rawSubpath.includes('\0')) {
      return new Response('Invalid preview path.', { status: 400 });
    }

    const cleanSub = rawSubpath.replace(/^\/+/, '');
    const artifacts = await deps.repository.listFileArtifacts(id);
    const candidates =
      cleanSub === ''
        ? ['workspace/index.html']
        : [`workspace/${cleanSub}`, `workspace/${cleanSub}.html`, `workspace/${cleanSub}/index.html`];

    const match = artifacts.find(
      (a) => candidates.includes(a.path) && Boolean(a.storageKey)
    );
    if (!match || !match.storageKey) {
      return new Response(`Preview asset not found: ${cleanSub || 'index.html'}`, { status: 404 });
    }
    const bytes = await deps.storage.getObject(match.storageKey);
    if (!bytes) {
      return new Response(`Stored object missing: ${match.storageKey}`, { status: 404 });
    }

    const contentType = resolvePreviewContentType(match.path, match.contentType);
    if (contentType.startsWith('text/html')) {
      let html = Buffer.from(bytes).toString('utf8');
      const baseHref = `/generations/${id}/preview/`;
      // Rewrite root-relative href="/..." and src="/..." to relative to preview base
      html = html
        .replace(/(href|src)=["']\/(?!\/)([^"']*)["']/gi, `$1="${baseHref}$2"`)
        .replace(/<head([^>]*)>/i, `<head$1><base href="${baseHref}" />`);
      return new Response(html, {
        status: 200,
        headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' },
      });
    }

    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store' },
    });
  };

  app.get('/generations/:id/preview', (c) => handleStaticPreview(c.req.param('id'), ''));
  app.get('/generations/:id/preview/*', (c) => {
    const id = c.req.param('id');
    const prefix = `/generations/${id}/preview/`;
    const pathname = new URL(c.req.url).pathname;
    const sub = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : '';
    return handleStaticPreview(id, decodeURIComponent(sub));
  });

  app.post('/generations/:id/sandbox/stop', async (c) => {
    const id = c.req.param('id');
    if (!deps.sandboxManager || !deps.sandboxManager.has(id)) {
      return c.json({ error: 'NOT_FOUND', message: 'No active sandbox in memory.' }, 404);
    }
    await deps.sandboxManager.stop(id);
    await deps.repository.updateSandboxSessionStatus(id, 'stopped');
    return c.json({ generationId: id, status: 'stopped' });
  });

  app.post('/generations/:id/sandbox/restart', async (c) => {
    const id = c.req.param('id');
    if (!deps.sandboxManager || !deps.sandboxManager.has(id)) {
      return c.json({ error: 'NOT_FOUND', message: 'No active sandbox in memory.' }, 404);
    }
    const info = await deps.sandboxManager.restart(id);
    await deps.repository.updateSandboxSessionStatus(id, 'running');
    return c.json({ generationId: id, status: 'running', previewUrl: info.url });
  });

  app.delete('/generations/:id/sandbox', async (c) => {
    const id = c.req.param('id');
    if (!deps.sandboxManager || !deps.sandboxManager.has(id)) {
      return c.json({ error: 'NOT_FOUND', message: 'No active sandbox in memory.' }, 404);
    }
    await deps.sandboxManager.destroy(id);
    await deps.repository.updateSandboxSessionStatus(id, 'destroyed', new Date().toISOString());
    return c.json({ generationId: id, status: 'destroyed' });
  });

  app.get('/generations/:id/archive', async (c) => {
    const id = c.req.param('id');
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    if (!deps.storage) {
      return c.json({ error: 'CONFIGURATION_ERROR', message: 'Artifact storage is not configured.' }, 500);
    }
    const artifacts = await deps.repository.listFileArtifacts(id);
    const entries: Array<{ name: string; data: Uint8Array }> = [];
    for (const artifact of artifacts) {
      if (!artifact.storageKey) continue;
      const data = await deps.storage.getObject(artifact.storageKey);
      if (data) {
        entries.push({ name: artifact.path, data });
      }
    }
    const zipBytes = buildZipArchive(entries);
    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${id}-artifacts.zip"`,
      },
    });
  });

  app.onError((err, c) => {
    if (err instanceof NotFoundError) {
      return c.json({ error: err.code, message: err.message }, 404);
    }
    if (err instanceof AakaarError) {
      return c.json({ error: err.code, message: err.message, details: err.details }, 400);
    }
    return c.json(
      {
        error: 'INTERNAL_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected server error',
      },
      500
    );
  });

  return app;
}
