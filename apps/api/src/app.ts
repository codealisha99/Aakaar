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
import { buildZipArchive } from './zip.js';

export const CreateGenerationRequestSchema = z.object({
  projectName: z.string().min(1),
  businessSpec: BusinessSpecificationSchema,
  goal: z.string().optional(),
});

export interface ApiDependencies {
  repository: AakaarRepository;
  storage?: ObjectStorageAdapter;
  triggerWorkflow: (params: {
    generationId: string;
    projectId: string;
    goal?: string;
  }) => Promise<void>;
  checkPreviewAvailable?: (url: string) => Promise<boolean>;
}

async function defaultCheckPreviewAvailable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(800) });
    return res.ok;
  } catch {
    return false;
  }
}

export function createApiApp(deps: ApiDependencies): Hono {
  const app = new Hono();

  app.use('*', cors());

  app.get('/health', (c) => c.json({ status: 'ok', service: 'aakaar-api' }));

  app.get('/generations', async (c) => {
    const generations = await deps.repository.listGenerations();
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

    const project = await deps.repository.createProject({
      name: parsed.data.projectName,
      businessSpec: parsed.data.businessSpec,
    });

    const generation = await deps.repository.createGeneration({
      projectId: project.id,
    });

    const workflowPromise = deps.triggerWorkflow({
      generationId: generation.id,
      projectId: project.id,
      goal: parsed.data.goal,
    });

    // Use Cloudflare Workers waitUntil if available; otherwise detach safely
    try {
      c.executionCtx.waitUntil(workflowPromise);
    } catch {
      workflowPromise.catch((err) => {
        console.error('Background generation workflow error:', err);
      });
    }

    return c.json(
      {
        generationId: generation.id,
        projectId: project.id,
        status: generation.status,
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
    const previewAvailable = generation.previewUrl
      ? await checker(generation.previewUrl)
      : false;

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
        available: previewAvailable,
        url: previewAvailable ? generation.previewUrl : undefined,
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
