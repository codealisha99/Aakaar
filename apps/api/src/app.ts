import { type Context, Hono, type Next } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import {
  AakaarError,
  BusinessSpecificationSchema,
  ConsoleLogger,
  EditSuggestionsSchema,
  Generation,
  NotFoundError,
  type ObjectStorageAdapter,
} from '@aakaar/shared';
import type { AakaarRepository, AuthStore } from '@aakaar/database';
import type { SandboxManager } from '@aakaar/sandbox';
import { buildZipArchive } from './zip.js';
import { CreateEditRequestSchema, createManualVersion } from './edits.js';
import { createAccountApp, resolveUser } from './account.js';
import { newSessionToken } from './passwords.js';

export const CreateGenerationRequestSchema = z.object({
  projectName: z.string().min(1),
  businessSpec: BusinessSpecificationSchema,
  goal: z.string().optional(),
  mode: z.enum(['live', 'simulation']).optional(),
});

export const CreateRevisionRequestSchema = z.object({
  instructions: z
    .string()
    .min(1)
    .max(4000)
    .refine((value) => value.trim().length > 0, 'instructions must not be blank'),
  source: z.enum(['prompt', 'guided']).optional(),
});

export const SetCurrentVersionRequestSchema = z.object({
  generationId: z.string().min(1),
});

export interface WorkflowTriggerParams {
  generationId: string;
  projectId: string;
  goal?: string;
  mode?: 'live' | 'simulation';
  revision?: { parentGenerationId: string; instructions: string };
}

export interface ApiDependencies {
  repository: AakaarRepository;
  storage?: ObjectStorageAdapter;
  sandboxManager?: SandboxManager;
  triggerWorkflow: (params: WorkflowTriggerParams) => Promise<void>;
  isWorkflowAvailable?: () => boolean;
  workflowUnavailableReason?: string;
  checkPreviewAvailable?: (url: string) => Promise<boolean>;
  /** Proxies the runner's suggestion call; the response is validated here before it reaches clients. */
  fetchSuggestions?: (generationId: string) => Promise<Response>;
  /** Accounts. Without it there are no /auth routes and every site is anonymous. */
  authStore?: AuthStore;
  /** False when this caller has made too many sign-in attempts. Omitted: no limit (local dev). */
  allowAuthAttempt?: (c: Context) => Promise<boolean>;
}

/** The published site and its download stay public: they are opened as plain links, so they carry no token. */
const PUBLIC_GENERATION_ROUTES = new Set(['preview', 'archive']);

const logger = new ConsoleLogger('AakaarAPI');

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

/** Runner functions are killed at 300s; a run with no progress for this long will never finish. */
const STALE_RUN_MS = 10 * 60 * 1000;
const TERMINAL = new Set(['completed', 'failed']);

async function failIfStale<T extends { id: string; status: string; updatedAt: string } | null>(
  repository: AakaarRepository,
  generation: T
): Promise<T> {
  if (!generation || TERMINAL.has(generation.status)) return generation;
  if (Date.now() - new Date(generation.updatedAt).getTime() < STALE_RUN_MS) return generation;
  return (await repository.updateGenerationStatus(generation.id, 'failed', {
    errorMessage:
      'This build stopped before finishing (time limit). Start it again, or improve the previous version.',
    executionStatus: 'failed',
  })) as unknown as T;
}

export function createApiApp(deps: ApiDependencies): Hono {
  const app = new Hono();
  const activeWorkflows = new Set<string>();

  const workflowUnavailable = (c: Context) =>
    c.json(
      {
        error: 'WORKFLOW_UNAVAILABLE',
        message:
          deps.workflowUnavailableReason ?? 'Generation execution is not configured in this runtime.',
      },
      503
    );

  const dispatchWorkflow = (c: Context, generation: Generation, params: WorkflowTriggerParams) => {
    if (activeWorkflows.has(generation.id)) return;
    activeWorkflows.add(generation.id);
    const workflowPromise = deps
      .triggerWorkflow(params)
      .catch(async (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error('Background generation workflow error', { generationId: generation.id, message: msg });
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
  };

  const previewUrlFor = async (generationId: string, origin: string): Promise<string | null> => {
    if (!deps.storage) return null;
    const artifacts = await deps.repository.listFileArtifacts(generationId);
    const hasIndex = artifacts.some((a) => a.path === 'workspace/index.html' && Boolean(a.storageKey));
    return hasIndex ? `${origin}/generations/${generationId}/preview/` : null;
  };

  app.use('*', cors());

  app.get('/health', (c) => c.json({ status: 'ok', service: 'aakaar-api' }));

  if (deps.authStore) {
    app.route(
      '/',
      createAccountApp({
        authStore: deps.authStore,
        repository: deps.repository,
        allowAttempt: deps.allowAuthAttempt,
      })
    );
  }

  // A site with an owner can only be read or changed by that owner; sites nobody owns stay open.
  const ownerOnly = (ownerOf: (c: Context) => Promise<string | null | undefined>) =>
    async (c: Context, next: Next) => {
      const ownerId = await ownerOf(c);
      if (!ownerId) return next();
      const user = deps.authStore ? await resolveUser(c, deps.authStore) : null;
      if (user?.id === ownerId) return next();
      return user
        ? c.json({ error: 'FORBIDDEN', message: 'This website belongs to another account.' }, 403)
        : c.json({ error: 'UNAUTHORIZED', message: 'Sign in to open this website.' }, 401);
    };
  const generationOwner = ownerOnly(async (c) => {
    const route = c.req.path.split('/')[3];
    if (route && PUBLIC_GENERATION_ROUTES.has(route)) return null;
    return (await deps.repository.getGeneration(c.req.param('id') ?? ''))?.userId;
  });
  const projectOwner = ownerOnly(
    async (c) => (await deps.repository.getProject(c.req.param('projectId') ?? ''))?.userId
  );
  app.use('/generations/:id', generationOwner);
  app.use('/generations/:id/*', generationOwner);
  app.use('/projects/:projectId/*', projectOwner);

  app.get('/generations', async (c) => {
    // ponytail: 2 DB round-trips per row (each a Worker subrequest, 50 max on Free); cap rows until this becomes a join + pagination.
    // Developer list: only sites nobody owns, so account holders' sites are never listed publicly.
    const generations = (await deps.repository.listGenerations())
      .filter((g) => !g.userId)
      .slice(0, LIST_LIMIT);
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
      return workflowUnavailable(c);
    }

    // Signed-in builds belong to the account; anonymous ones can be claimed after signing up.
    const owner = deps.authStore ? await resolveUser(c, deps.authStore) : null;
    // Only the builder's browser gets this token, so only it can attach the site to an account later.
    const claim = owner ? null : await newSessionToken();
    const project = await deps.repository.createProject({
      ...(owner ? { userId: owner.id } : {}),
      ...(claim ? { claimTokenHash: claim.tokenHash } : {}),
      name: parsed.data.projectName,
      businessSpec: parsed.data.businessSpec,
    });

    const generation = await deps.repository.createGeneration({
      projectId: project.id,
      goal: parsed.data.goal,
    });

    dispatchWorkflow(c, generation, {
      generationId: generation.id,
      projectId: project.id,
      goal: parsed.data.goal,
      mode: parsed.data.mode,
    });

    return c.json(
      {
        generationId: generation.id,
        projectId: project.id,
        status: generation.status,
        mode: parsed.data.mode ?? 'live',
        ...(claim ? { claimToken: claim.token } : {}),
      },
      202
    );
  });

  app.post('/generations/:id/revisions', async (c) => {
    const parentId = c.req.param('id');
    const parsed = CreateRevisionRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'Invalid revision request payload.',
          issues: parsed.error.issues,
        },
        400
      );
    }

    const parent = await deps.repository.getGeneration(parentId);
    if (!parent) {
      throw new NotFoundError('Generation', parentId);
    }
    if (parent.status !== 'completed') {
      return c.json(
        {
          error: 'PARENT_NOT_READY',
          message: `Generation ${parentId} is ${parent.status}; only completed versions can be edited.`,
        },
        409
      );
    }
    if (deps.isWorkflowAvailable && !deps.isWorkflowAvailable()) {
      return workflowUnavailable(c);
    }

    const revision = await deps.repository.createGeneration({
      projectId: parent.projectId,
      parentGenerationId: parent.id,
      revisionRequest: parsed.data.instructions,
    });
    dispatchWorkflow(c, revision, {
      generationId: revision.id,
      projectId: parent.projectId,
      revision: { parentGenerationId: parent.id, instructions: parsed.data.instructions },
    });

    return c.json(
      {
        generationId: revision.id,
        projectId: parent.projectId,
        parentGenerationId: parent.id,
        status: revision.status,
      },
      202
    );
  });

  // Direct visual edits: a completed version built from the parent with the given files replaced (no LLM).
  app.post('/generations/:id/edits', async (c) => {
    const parentId = c.req.param('id');
    const parsed = CreateEditRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: 'VALIDATION_ERROR', message: 'Invalid edit request payload.', issues: parsed.error.issues },
        400
      );
    }
    const parent = await deps.repository.getGeneration(parentId);
    if (!parent) {
      throw new NotFoundError('Generation', parentId);
    }
    if (parent.status !== 'completed') {
      return c.json(
        {
          error: 'PARENT_NOT_READY',
          message: `Generation ${parentId} is ${parent.status}; only completed versions can be edited.`,
        },
        409
      );
    }
    if (!deps.storage) {
      return c.json({ error: 'CONFIGURATION_ERROR', message: 'Artifact storage is not configured.' }, 500);
    }
    const version = await createManualVersion({ repository: deps.repository, storage: deps.storage }, parent, parsed.data);
    return c.json(
      {
        generationId: version.id,
        projectId: version.projectId,
        parentGenerationId: parent.id,
        status: version.status,
      },
      201
    );
  });

  app.get('/projects/:projectId/versions', async (c) => {
    const projectId = c.req.param('projectId');
    const project = await deps.repository.getProject(projectId);
    if (!project) {
      throw new NotFoundError('Project', projectId);
    }
    const generations = await deps.repository.listProjectGenerations(projectId);
    const latestCompleted = [...generations].reverse().find((g) => g.status === 'completed');
    const currentGenerationId = project.currentGenerationId ?? latestCompleted?.id ?? null;
    const origin = new URL(c.req.url).origin;

    // ponytail: one artifact lookup per version; fine for the handful of versions a site accumulates.
    const versions = await Promise.all(
      generations.map(async (gen, index) => ({
        generationId: gen.id,
        version: index + 1,
        status: gen.status,
        createdAt: gen.createdAt,
        completedAt: gen.completedAt ?? null,
        parentGenerationId: gen.parentGenerationId ?? null,
        revisionRequest: gen.revisionRequest ?? null,
        isCurrent: gen.id === currentGenerationId,
        previewUrl: await previewUrlFor(gen.id, origin),
      }))
    );

    return c.json({
      projectId,
      projectName: project.name,
      currentGenerationId,
      versions,
    });
  });

  app.post('/projects/:projectId/current', async (c) => {
    const projectId = c.req.param('projectId');
    const parsed = SetCurrentVersionRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        {
          error: 'VALIDATION_ERROR',
          message: 'Invalid restore request payload.',
          issues: parsed.error.issues,
        },
        400
      );
    }
    const project = await deps.repository.getProject(projectId);
    if (!project) {
      throw new NotFoundError('Project', projectId);
    }
    const target = await deps.repository.getGeneration(parsed.data.generationId);
    if (!target || target.projectId !== projectId) {
      throw new NotFoundError('Generation', parsed.data.generationId);
    }
    if (target.status !== 'completed') {
      return c.json(
        {
          error: 'VERSION_NOT_READY',
          message: `Generation ${target.id} is ${target.status}; only completed versions can be restored.`,
        },
        409
      );
    }
    await deps.repository.setProjectCurrentGeneration(projectId, target.id);
    return c.json({ projectId, currentGenerationId: target.id });
  });

  app.get('/generations/:id/suggestions', async (c) => {
    const id = c.req.param('id');
    const generation = await deps.repository.getGeneration(id);
    if (!generation) {
      throw new NotFoundError('Generation', id);
    }
    if (!deps.fetchSuggestions) {
      return c.json(
        {
          error: 'SUGGESTIONS_UNAVAILABLE',
          message: 'Guided suggestions are not configured in this runtime.',
        },
        503
      );
    }
    const suggestionsFailed = (message: string) =>
      c.json({ error: 'SUGGESTIONS_FAILED', message }, 502);

    let res: Response;
    try {
      res = await deps.fetchSuggestions(id);
    } catch (err) {
      logger.error('Suggestion runner unreachable', { generationId: id, error: String(err) });
      return suggestionsFailed('Suggestion runner is unreachable.');
    }
    if (!res.ok) {
      logger.error('Suggestion runner rejected request', { generationId: id, status: res.status });
      return suggestionsFailed(`Suggestion runner responded with ${res.status}.`);
    }
    const parsed = EditSuggestionsSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) {
      logger.error('Suggestion runner returned invalid payload', { generationId: id });
      return suggestionsFailed('Suggestion runner returned an invalid payload.');
    }
    return c.json(parsed.data);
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
    const generation = await failIfStale(deps.repository, await deps.repository.getGeneration(id));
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
    const generation = await failIfStale(deps.repository, await deps.repository.getGeneration(id));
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
