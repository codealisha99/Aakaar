import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import type { DesignSpecification, Generation, SandboxSession } from '@aakaar/shared';
import { createApiApp } from '../../apps/api/src/app.js';
import { createWorkerApp } from '../../apps/api/src/index.js';
import {
  FileAakaarRepository,
  FilesystemObjectStorageAdapter,
  InMemoryAakaarRepository,
} from '../../packages/database/src/index.js';
import { SandboxManager } from '../../packages/sandbox/src/core/manager.js';
import type { SandboxProvider } from '../../packages/sandbox/src/core/provider.js';
import { createDefaultToolRegistry } from '../../packages/tools/src/index.js';
import { GenerationWorkflowRunner } from '../../packages/workflow/src/index.js';

const BUSINESS_SPEC = {
  businessName: 'Mangalorian Bakery',
  industry: 'Bakery',
  description: 'Artisan sourdough',
  targetAudience: 'Local residents',
  brandTone: 'Warm',
  productsOrServices: [{ name: 'Loaf', description: 'Country sourdough' }],
};

function makeFakeSession(workspacePath: string): SandboxSession {
  const now = new Date().toISOString();
  return {
    id: 'sbx_test',
    generationId: 'gen_test',
    provider: 'local-test',
    workspacePath,
    status: 'ready',
    createdAt: now,
    updatedAt: now,
  };
}

const BASE_SPEC: DesignSpecification = {
  version: 1,
  designDirection: 'Warm editorial',
  brandInterpretation: 'Craft',
  colorTokens: {
    primary: '#7C3F1D',
    secondary: '#A6633C',
    accent: '#D97706',
    background: '#FBF7F2',
    surface: '#FFFFFF',
    textPrimary: '#2E2520',
    textSecondary: '#6B5B53',
  },
  typography: {
    headingFont: 'Georgia, serif',
    bodyFont: 'system-ui, sans-serif',
    scale: { h1: '2.5rem', body: '1rem' },
  },
  spacingSystem: {
    unit: '8px',
    sectionPadding: '48px 24px',
    containerMaxWidth: '1040px',
  },
  pageStructure: [
    {
      route: '/',
      title: 'Home',
      sections: [
        { name: 'Hero', purpose: 'Intro', contentSummary: 'Hero headline' },
        { name: 'Visit', purpose: 'Location', contentSummary: 'Address and inquiry form' },
      ],
    },
    {
      route: '/menu',
      title: 'Menu',
      sections: [{ name: 'Menu', purpose: 'Items', contentSummary: 'Product cards' }],
    },
  ],
  componentSpecifications: [
    { name: 'MenuCard', purpose: 'Item card', props: ['title'], behavior: 'Static' },
  ],
  responsiveRules: ['Mobile stack below 768px'],
  interactionRequirements: ['Navigation links and contact form submission'],
  accessibilityRequirements: ['Landmarks and labels'],
  sourceReferences: [],
  assumptions: [],
};

const VALID_CSS = `
:root { --p: #7C3F1D; --s: #A6633C; --a: #D97706; --bg: #FBF7F2; --sf: #FFFFFF; --tp: #2E2520; --ts: #6B5B53; }
body { font-family: system-ui, sans-serif; background: var(--bg); color: var(--tp); }
h1, h2 { font-family: Georgia, serif; }
:focus-visible { outline: 2px solid var(--a); }
@media (max-width: 768px) { body { padding: 8px; } }
`;

const VALID_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Test Site</title><link rel="stylesheet" href="/styles.css" /></head>
<body>
<header><nav><a href="/">Home</a><a href="/menu">Menu</a></nav></header>
<main>
  <section id="hero"><h1>Hero</h1></section>
  <section id="menu"><article class="menu-card">Item</article></section>
  <section id="visit"><h2>Visit</h2><form><label for="n">Name</label><input id="n" type="text" /><button type="submit">Send</button></form></section>
</main>
<footer><p>Footer</p></footer>
</body>
</html>`;

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function json(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function seedCompletedVersion(
  repo: InMemoryAakaarRepository,
  projectId: string,
  overrides?: { parentGenerationId?: string; revisionRequest?: string }
): Promise<Generation> {
  const gen = await repo.createGeneration({ projectId, ...overrides });
  await repo.updateGenerationStatus(gen.id, 'planning');
  return repo.updateGenerationStatus(gen.id, 'completed');
}

async function putWorkspaceFile(
  repo: InMemoryAakaarRepository,
  storage: FilesystemObjectStorageAdapter,
  generationId: string,
  artifactPath: string,
  content: string
): Promise<void> {
  const storageKey = `generations/${generationId}/${artifactPath}`;
  await storage.putObject(storageKey, content, 'text/plain');
  await repo.saveFileArtifact({
    generationId,
    path: artifactPath,
    storageKey,
    checksum: 'test',
    category: 'source',
    sizeBytes: Buffer.byteLength(content),
    contentType: 'text/plain',
    createdByAgent: 'builder',
  });
}

describe('Site editing API: revisions, versions, restore, suggestions', () => {
  it('POST /generations/:id/revisions returns 404 for an unknown parent and 409 while the parent is not completed', async () => {
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const pending = await repo.createGeneration({ projectId: project.id });
    const app = createApiApp({
      repository: repo,
      triggerWorkflow: async () => {
        throw new Error('must not trigger');
      },
    });

    const missing = await app.request('/generations/gen_missing/revisions', json({ instructions: 'Add hours' }));
    expect(missing.status).toBe(404);

    const conflict = await app.request(`/generations/${pending.id}/revisions`, json({ instructions: 'Add hours' }));
    expect(conflict.status).toBe(409);
    expect(((await conflict.json()) as { error: string }).error).toBe('PARENT_NOT_READY');

    const invalid = await app.request(`/generations/${pending.id}/revisions`, json({ instructions: '   ' }));
    expect(invalid.status).toBe(400);
  });

  it('POST /generations/:id/revisions returns 202, links the new version to its parent, and triggers the runner with the revision', async () => {
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const parent = await seedCompletedVersion(repo, project.id);
    const triggered: unknown[] = [];
    const app = createApiApp({
      repository: repo,
      triggerWorkflow: async (params) => {
        triggered.push(params);
      },
    });

    const res = await app.request(
      `/generations/${parent.id}/revisions`,
      json({ instructions: 'Add opening hours', source: 'guided' })
    );
    expect(res.status).toBe(202);
    const body = (await res.json()) as { generationId: string; projectId: string; parentGenerationId: string; status: string };
    expect(body).toMatchObject({ projectId: project.id, parentGenerationId: parent.id, status: 'pending' });
    expect(body.generationId).toMatch(/^gen_/);
    expect(body.generationId).not.toBe(parent.id);

    expect(await repo.getGeneration(body.generationId)).toMatchObject({
      projectId: project.id,
      parentGenerationId: parent.id,
      revisionRequest: 'Add opening hours',
    });
    expect(triggered).toEqual([
      {
        generationId: body.generationId,
        projectId: project.id,
        revision: { parentGenerationId: parent.id, instructions: 'Add opening hours' },
      },
    ]);
  });

  it('GET /projects/:id/versions lists versions oldest first, falls back to the latest completed version, and exposes previews', async () => {
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(await makeTempDir('versions-art-'));
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const v1 = await seedCompletedVersion(repo, project.id);
    const failed = await repo.createGeneration({ projectId: project.id });
    await repo.updateGenerationStatus(failed.id, 'failed');
    const v2 = await seedCompletedVersion(repo, project.id, {
      parentGenerationId: v1.id,
      revisionRequest: 'Add hours',
    });
    await putWorkspaceFile(repo, storage, v2.id, 'workspace/index.html', VALID_HTML);

    const app = createApiApp({ repository: repo, storage, triggerWorkflow: async () => {} });
    const res = await app.request(`/projects/${project.id}/versions`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      currentGenerationId: string;
      versions: Array<Record<string, unknown>>;
    };

    expect(body.currentGenerationId).toBe(v2.id);
    expect(body.versions.map((v) => v.generationId)).toEqual([v1.id, failed.id, v2.id]);
    expect(body.versions.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(body.versions.map((v) => v.isCurrent)).toEqual([false, false, true]);
    expect(body.versions[2]).toMatchObject({
      parentGenerationId: v1.id,
      revisionRequest: 'Add hours',
      previewUrl: `http://localhost/generations/${v2.id}/preview/`,
    });
    expect(body.versions[0]!.previewUrl).toBeNull();
  });

  it('POST /projects/:id/current restores a completed version of that project only', async () => {
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const other = await repo.createProject({ name: 'Other', businessSpec: BUSINESS_SPEC });
    const v1 = await seedCompletedVersion(repo, project.id);
    await seedCompletedVersion(repo, project.id, { parentGenerationId: v1.id, revisionRequest: 'Edit' });
    const foreign = await seedCompletedVersion(repo, other.id);
    const pending = await repo.createGeneration({ projectId: project.id });
    const app = createApiApp({ repository: repo, triggerWorkflow: async () => {} });

    const restored = await app.request(`/projects/${project.id}/current`, json({ generationId: v1.id }));
    expect(restored.status).toBe(200);
    expect(await restored.json()).toEqual({ projectId: project.id, currentGenerationId: v1.id });

    const versions = (await (await app.request(`/projects/${project.id}/versions`)).json()) as {
      currentGenerationId: string;
    };
    expect(versions.currentGenerationId).toBe(v1.id);

    const crossProject = await app.request(`/projects/${project.id}/current`, json({ generationId: foreign.id }));
    expect(crossProject.status).toBe(404);

    const unfinished = await app.request(`/projects/${project.id}/current`, json({ generationId: pending.id }));
    expect(unfinished.status).toBe(409);
    expect(((await unfinished.json()) as { error: string }).error).toBe('VERSION_NOT_READY');
  });

  it('applies the hourly generation cap to revisions as well as new generations', async () => {
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const parent = await seedCompletedVersion(repo, project.id);
    const app = createWorkerApp(
      {
        AAKAAR_ALLOW_IN_MEMORY: 'true',
        EXECUTION_RUNNER_URL: 'https://runner.example.test',
        EXECUTION_RUNNER_TOKEN: 'test-token',
        AAKAAR_MAX_GENERATIONS_PER_HOUR: '1',
      },
      { repository: repo }
    );

    const res = await app.request(`/generations/${parent.id}/revisions`, json({ instructions: 'Add hours' }));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toBe('RATE_LIMITED');
  });

  it('GET /generations/:id/suggestions validates the runner payload and reports misconfiguration', async () => {
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const gen = await seedCompletedVersion(repo, project.id);
    const questions = ['q1', 'q2', 'q3'].map((id) => ({
      id,
      question: `Question ${id}?`,
      why: 'Because.',
      options: ['Yes', 'No'],
      allowFreeText: true,
    }));

    const ok = createApiApp({
      repository: repo,
      triggerWorkflow: async () => {},
      fetchSuggestions: async () => Response.json({ generationId: gen.id, questions }),
    });
    const good = await ok.request(`/generations/${gen.id}/suggestions`);
    expect(good.status).toBe(200);
    expect(await good.json()).toEqual({ generationId: gen.id, questions });

    const invalid = createApiApp({
      repository: repo,
      triggerWorkflow: async () => {},
      fetchSuggestions: async () => Response.json({ generationId: gen.id, questions: [] }),
    });
    const bad = await invalid.request(`/generations/${gen.id}/suggestions`);
    expect(bad.status).toBe(502);
    expect(((await bad.json()) as { error: string }).error).toBe('SUGGESTIONS_FAILED');

    const unconfigured = createApiApp({ repository: repo, triggerWorkflow: async () => {} });
    expect((await unconfigured.request(`/generations/${gen.id}/suggestions`)).status).toBe(503);
    expect((await ok.request('/generations/gen_missing/suggestions')).status).toBe(404);
  });

  it('FileAakaarRepository persists parent links, revision requests, and the current version across reloads', async () => {
    const dir = await makeTempDir('versions-store-');
    const file = path.join(dir, 'store.json');
    const repo = new FileAakaarRepository(file);
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const parent = await seedCompletedVersion(repo, project.id);
    const revision = await seedCompletedVersion(repo, project.id, {
      parentGenerationId: parent.id,
      revisionRequest: 'Add hours',
    });

    const reloaded = new FileAakaarRepository(file);
    expect(await reloaded.getGeneration(revision.id)).toMatchObject({
      parentGenerationId: parent.id,
      revisionRequest: 'Add hours',
    });
    expect((await reloaded.getProject(project.id))?.currentGenerationId).toBe(revision.id);
  });
});

describe('Revision workflow path', () => {
  it('seeds the parent workspace into the sandbox, skips Orchestrator and Designer, and promotes the new version', async () => {
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(await makeTempDir('rev-art-'));
    const ws = await makeTempDir('rev-ws-');
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const parent = await seedCompletedVersion(repo, project.id);
    const singlePageSpec: DesignSpecification = {
      ...BASE_SPEC,
      pageStructure: [BASE_SPEC.pageStructure[0]!],
    };
    await repo.saveDesignSpecification(parent.id, singlePageSpec);
    const parentHtml = VALID_HTML.replace('<a href="/menu">Menu</a>', '<a href="#visit">Visit</a>').replace('Item</article>', 'Loaf</article>');
    await putWorkspaceFile(repo, storage, parent.id, 'workspace/index.html', parentHtml);
    await putWorkspaceFile(repo, storage, parent.id, 'workspace/styles.css', `${VALID_CSS}\n/* parent-marker */`);

    const revision = await repo.createGeneration({
      projectId: project.id,
      parentGenerationId: parent.id,
      revisionRequest: 'Make the hero say Fresh Bread',
    });
    const forbidden = (role: string) =>
      new MockLanguageModelV1({
        doGenerate: async () => {
          throw new Error(`${role} must not run for a revision`);
        },
      });
    const provider: SandboxProvider = {
      name: 'local-test',
      createSandbox: async () => makeFakeSession(ws),
      execCommand: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', durationMs: 2, timedOut: false }),
      destroySandbox: async () => {},
    };
    const seen: { css?: string; prompt?: string } = {};
    const runner = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: createDefaultToolRegistry(),
      sandboxManager: new SandboxManager(provider),
      storage,
      models: {
        orchestrator: forbidden('orchestrator'),
        designer: forbidden('designer'),
        builder: new MockLanguageModelV1({
          doGenerate: async (options) => {
            seen.prompt = JSON.stringify(options.prompt);
            seen.css = await fs.readFile(path.join(ws, 'styles.css'), 'utf8');
            await fs.writeFile(
              path.join(ws, 'index.html'),
              parentHtml.replace('<h1>Hero</h1>', '<h1>Fresh Bread</h1>')
            );
            return {
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 1, completionTokens: 1 },
              text: JSON.stringify({
                filesCreated: [],
                filesModified: ['index.html'],
                dependenciesAdded: [],
                buildResult: { success: true, exitCode: 0, summary: 'Built' },
                errorsEncountered: [],
                remainingWork: [],
              }),
            };
          },
        }),
        qa: new MockLanguageModelV1({
          doGenerate: async () => ({
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'stop',
            usage: { promptTokens: 1, completionTokens: 1 },
            text: JSON.stringify({ status: 'passed', summary: 'Passed', issues: [], checksRun: ['smoke'] }),
          }),
        }),
      },
    });

    const final = await runner.run({
      generationId: revision.id,
      projectId: project.id,
      revision: { parentGenerationId: parent.id, instructions: 'Make the hero say Fresh Bread' },
    });

    expect(final.errorMessage).toBeUndefined();
    expect(final.status).toBe('completed');
    expect(seen.css).toContain('parent-marker');
    expect(seen.prompt).toContain('REVISION REQUEST');
    expect(seen.prompt).toContain('Make the hero say Fresh Bread');
    expect((await repo.getProject(project.id))?.currentGenerationId).toBe(revision.id);

    const revisionSpec = await repo.getDesignSpecification(revision.id);
    const parentSpec = await repo.getDesignSpecification(parent.id);
    expect(revisionSpec).not.toBeNull();
    expect(revisionSpec!.id).not.toBe(parentSpec!.id);

    const agentRoles = (await repo.listAgentRuns(revision.id)).map((r) => r.agentRole);
    expect(agentRoles).not.toContain('orchestrator');
    expect(agentRoles).not.toContain('designer');
    expect(agentRoles).toContain('builder');
  });
});

describe('Time limits: deadline-aware completion and stale-run guard', () => {
  it('keeps a built site as completed-with-issues instead of starting a repair past the deadline', async () => {
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(await makeTempDir('dl-art-'));
    const ws = await makeTempDir('dl-ws-');
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const parent = await seedCompletedVersion(repo, project.id);
    await repo.saveDesignSpecification(parent.id, { ...BASE_SPEC, pageStructure: [BASE_SPEC.pageStructure[0]!] });
    await putWorkspaceFile(repo, storage, parent.id, 'workspace/index.html', VALID_HTML);
    await putWorkspaceFile(repo, storage, parent.id, 'workspace/styles.css', VALID_CSS);
    const revision = await repo.createGeneration({ projectId: project.id, parentGenerationId: parent.id });

    let builderCalls = 0;
    const reply = (text: string) => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop' as const,
      usage: { promptTokens: 1, completionTokens: 1 },
      text,
    });
    const runner = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: createDefaultToolRegistry(),
      sandboxManager: new SandboxManager({
        name: 'local-test',
        createSandbox: async () => makeFakeSession(ws),
        execCommand: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', durationMs: 2, timedOut: false }),
        destroySandbox: async () => {},
      } as SandboxProvider),
      storage,
      models: {
        builder: new MockLanguageModelV1({
          doGenerate: async () => {
            builderCalls++;
            return reply(JSON.stringify({
              filesCreated: [], filesModified: [], dependenciesAdded: [],
              buildResult: { success: true, exitCode: 0, summary: 'Built' },
              errorsEncountered: [], remainingWork: [],
            }));
          },
        }),
        qa: new MockLanguageModelV1({
          doGenerate: async () =>
            reply(JSON.stringify({
              status: 'failed', summary: 'CTA missing', checksRun: ['smoke'],
              issues: [{ severity: 'high', category: 'functionality', description: 'Primary CTA missing',
                affected_page: '/', suggested_fix: 'Add a CTA' }],
            })),
        }),
      },
    });

    const final = await runner.run({
      generationId: revision.id,
      projectId: project.id,
      revision: { parentGenerationId: parent.id, instructions: 'Tweak copy' },
      deadlineAt: Date.now(), // already out of time for a repair
    });

    expect(final.status).toBe('completed');
    expect(final.validationStatus).toBe('failed');
    expect(final.errorMessage).toMatch(/^Completed with open issues/);
    expect(builderCalls).toBe(1); // no repair attempted
    expect((await repo.listFileArtifacts(revision.id)).some((a) => a.path === 'workspace/index.html')).toBe(true);
  });

  it('marks a run that stopped making progress as failed when its status is read', async () => {
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const gen = await repo.createGeneration({ projectId: project.id });
    await repo.updateGenerationStatus(gen.id, 'planning');
    const app = createApiApp({ repository: repo, triggerWorkflow: async () => {} });

    const fresh = await (await app.request(`/generations/${gen.id}/status`)).json();
    expect(fresh.status).toBe('planning');

    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 11 * 60 * 1000);
      const stale = await (await app.request(`/generations/${gen.id}/status`)).json();
      expect(stale.status).toBe('failed');
      expect(stale.errorMessage).toMatch(/stopped before finishing/);
    } finally {
      vi.useRealTimers();
    }
  });
});
