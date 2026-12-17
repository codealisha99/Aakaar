import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import { createApiApp } from '../../apps/api/src/app.js';
import {
  fetchGenerationInspection,
  fetchGenerationsList,
} from '../../apps/studio/src/lib/inspector-types.js';
import {
  FileAakaarRepository,
  FilesystemObjectStorageAdapter,
  findWorkspaceRoot,
  InMemoryAakaarRepository,
  resolveSafeStorageKey,
} from '@aakaar/database';
import {
  cleanupRetainedSandbox,
  SandboxManager,
  type SandboxProvider,
} from '@aakaar/sandbox';
import {
  PathTraversalError,
  redactSecrets,
  SandboxSession,
  sanitizeValue,
} from '@aakaar/shared';
import { createDefaultToolRegistry } from '@aakaar/tools';
import {
  ArtifactPersistenceService,
  GenerationWorkflowRunner,
} from '@aakaar/workflow';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'aakaar-obs-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Observability, Artifact Persistence & Generation Inspector', () => {
  it('1 & 2 & 9: persists AgentExecutionRecord, ToolInvocationRecord, and distinguishes simulation vs live', async () => {
    const tmpDir = await makeTempDir();
    const repo = new FileAakaarRepository(path.join(tmpDir, 'store.json'));
    const storage = new FilesystemObjectStorageAdapter(path.join(tmpDir, 'artifacts'));
    const registry = createDefaultToolRegistry();

    const project = await repo.createProject({
      name: 'Obs Bakery',
      businessSpec: {
        businessName: 'Obs Bakery',
        industry: 'Bakery',
        description: 'Bread',
        targetAudience: 'Locals',
        brandTone: 'Warm',
        productsOrServices: [{ name: 'Loaf', description: 'Sourdough' }],
      },
    });
    const generation = await repo.createGeneration({ projectId: project.id });

    let step = 0;
    const orchModel = new MockLanguageModelV1({
      doGenerate: async () => {
        step += 1;
        if (step === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'tool-calls',
            usage: { promptTokens: 10, completionTokens: 10 },
            toolCalls: [
              { toolCallType: 'function', toolCallId: 't1', toolName: 'get_project_state', args: '{}' },
            ],
          };
        }
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 10, completionTokens: 10 },
          text: JSON.stringify({
            decision: 'complete',
            reason: 'Simulated completion',
            summary: 'Done',
          }),
        };
      },
    });

    const workflow = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: registry,
      storage,
      models: { orchestrator: orchModel },
    });

    await workflow.run({ generationId: generation.id, projectId: project.id });

    // Re-read from disk to verify cross-process persistence
    const reloadedRepo = new FileAakaarRepository(path.join(tmpDir, 'store.json'));
    const runs = await reloadedRepo.listAgentRuns(generation.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.executionMode).toBe('simulation');
    expect(runs[0]?.decisionSummary).toContain('[Simulated deterministic response]');

    const invocations = await reloadedRepo.listToolInvocations(generation.id);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.toolName).toBe('get_project_state');
    expect(invocations[0]?.agentRunId).toBe(runs[0]?.id);
    expect(invocations[0]?.status).toBe('success');

    const transitions = await reloadedRepo.listWorkflowTransitions(generation.id);
    expect(transitions.length).toBeGreaterThanOrEqual(2);
  });

  it('3: redacts API keys, secrets, and credentials while preserving token counts', () => {
    const redacted = redactSecrets({
      OPENROUTER_API_KEY: 'sk-or-v1-secret-123',
      accessToken: 'tok-xyz',
      promptTokens: 120,
      nested: [{ password: 'pw', safe: 'ok' }],
    });

    expect(redacted.OPENROUTER_API_KEY).toBe('[REDACTED]');
    expect(redacted.accessToken).toBe('[REDACTED]');
    expect(redacted.promptTokens).toBe(120);
    expect((redacted.nested as Array<Record<string, unknown>>)[0]?.password).toBe('[REDACTED]');
    expect((redacted.nested as Array<Record<string, unknown>>)[0]?.safe).toBe('ok');

    const sanitized = sanitizeValue({ secretKey: 'abc', longText: 'x'.repeat(3000) });
    expect((sanitized as Record<string, unknown>).secretKey).toBe('[REDACTED]');
    expect(String((sanitized as Record<string, unknown>).longText)).toContain('[truncated');
  });

  it('4 & 5: persists workspace artifacts excluding node_modules/.env, prevents traversal, and retrieves after sandbox destroy', async () => {
    const tmpDir = await makeTempDir();
    const workspaceDir = path.join(tmpDir, 'workspace');
    await fs.mkdir(path.join(workspaceDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(workspaceDir, 'node_modules', 'pkg'), { recursive: true });

    await fs.writeFile(path.join(workspaceDir, 'index.html'), '<h1>Bakery</h1>');
    await fs.writeFile(path.join(workspaceDir, 'src', 'app.js'), 'console.log("ok")');
    await fs.writeFile(path.join(workspaceDir, 'package.json'), '{"name":"bakery"}');
    await fs.writeFile(path.join(workspaceDir, 'node_modules', 'pkg', 'index.js'), 'ignored');
    await fs.writeFile(path.join(workspaceDir, '.env'), 'OPENROUTER_API_KEY=secret');

    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(path.join(tmpDir, 'artifacts'));
    const persistence = new ArtifactPersistenceService(storage, repo);

    const project = await repo.createProject({
      name: 'Art Test',
      businessSpec: {
        businessName: 'Art Test',
        industry: 'Test',
        description: 'Desc',
        targetAudience: 'All',
        brandTone: 'Clean',
        productsOrServices: [{ name: 'Item', description: 'Desc' }],
      },
    });
    const gen = await repo.createGeneration({ projectId: project.id });

    await persistence.persistGenerationArtifacts({
      generation: gen,
      workspaceRoot: workspaceDir,
    });

    // Simulate sandbox destruction
    await fs.rm(workspaceDir, { recursive: true, force: true });

    const artifacts = await repo.listFileArtifacts(gen.id);
    const paths = artifacts.map((a) => a.path);
    expect(paths).toContain('workspace/index.html');
    expect(paths).toContain('workspace/src/app.js');
    expect(paths).toContain('workspace/package.json');
    expect(paths).toContain('metadata/generation-summary.json');
    expect(paths.some((p) => p.includes('node_modules'))).toBe(false);
    expect(paths.some((p) => p.includes('.env'))).toBe(false);

    const htmlArt = artifacts.find((a) => a.path === 'workspace/index.html')!;
    expect(htmlArt.checksum).toMatch(/^[a-f0-9]{64}$/);
    const bytes = await storage.getObject(htmlArt.storageKey!);
    expect(new TextDecoder().decode(bytes!)).toBe('<h1>Bakery</h1>');

    expect(() => resolveSafeStorageKey(storage.rootDir, '../../etc/passwd')).toThrow(
      PathTraversalError
    );
  });

  it('6: supports sandbox retention on success and explicit cleanup', async () => {
    const tmpDir = await makeTempDir();
    const sbxBase = path.join(tmpDir, 'sandboxes');
    let destroyedCount = 0;

    const provider: SandboxProvider = {
      name: 'mock-docker',
      async checkAvailability() {},
      async createSandbox(opts): Promise<SandboxSession> {
        const ws = path.join(sbxBase, opts.generationId);
        await fs.mkdir(ws, { recursive: true });
        return {
          id: `sbx_${opts.generationId}`,
          generationId: opts.generationId,
          provider: 'mock-docker',
          containerId: 'cid_retain',
          workspacePath: ws,
          status: 'ready',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      },
      async execCommand() {
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1, timedOut: false };
      },
      async startBackgroundProcess() {
        return { url: 'http://127.0.0.1:40000', hostPort: 40000, containerPort: 3000, status: 'running' };
      },
      async stopBackgroundProcess() {},
      async getLogs() {
        return { stdout: '', stderr: '' };
      },
      async getStatus() {
        return 'running';
      },
      async destroySandbox() {
        destroyedCount += 1;
      },
    };

    const manager = new SandboxManager(provider);
    const managed = await manager.create({ generationId: 'gen_retain' });
    expect(manager.has('gen_retain')).toBe(true);
    expect(destroyedCount).toBe(0);

    // Explicit cleanup removes retained workspace
    const cleanupRes = await cleanupRetainedSandbox({
      generationId: 'gen_retain',
      workspaceBaseDir: sbxBase,
    });
    expect(cleanupRes.removedWorkspaces).toContain(managed.session.workspacePath);
  });

  it('7 & 8: Studio inspector data loading, artifact download, and archive download', async () => {
    const tmpDir = await makeTempDir();
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(path.join(tmpDir, 'artifacts'));
    const persistence = new ArtifactPersistenceService(storage, repo);

    const project = await repo.createProject({
      name: 'Inspector Bakery',
      businessSpec: {
        businessName: 'Inspector Bakery',
        industry: 'Bakery',
        description: 'Desc',
        targetAudience: 'All',
        brandTone: 'Warm',
        productsOrServices: [{ name: 'Bread', description: 'Loaf' }],
      },
    });
    const gen = await repo.createGeneration({ projectId: project.id });
    await persistence.persistArtifact({
      generationId: gen.id,
      artifactPath: 'workspace/index.html',
      content: '<h1>Inspector Bakery</h1>',
      category: 'source',
      createdByAgent: 'builder',
    });

    const app = createApiApp({
      repository: repo,
      storage,
      triggerWorkflow: async () => {},
      checkPreviewAvailable: async () => false,
    });

    const mockFetch: typeof fetch = (input, init) =>
      app.request(typeof input === 'string' ? input.replace('http://api.test', '') : input, init);

    const list = await fetchGenerationsList('http://api.test', mockFetch);
    expect(list).toHaveLength(1);
    expect(list[0]?.projectName).toBe('Inspector Bakery');

    const inspection = await fetchGenerationInspection('http://api.test', gen.id, mockFetch);
    expect(inspection.generation.id).toBe(gen.id);
    expect(inspection.previewStatus.available).toBe(true);
    expect(inspection.previewStatus.mode).toBe('static_artifact');
    expect(inspection.artifacts).toHaveLength(1);

    const artRes = await app.request(
      `/generations/${gen.id}/artifact?path=${encodeURIComponent('workspace/index.html')}&download=1`
    );
    expect(artRes.status).toBe(200);
    expect(await artRes.text()).toBe('<h1>Inspector Bakery</h1>');
    expect(artRes.headers.get('content-disposition')).toContain('index.html');

    const zipRes = await app.request(`/generations/${gen.id}/archive`);
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get('content-type')).toBe('application/zip');
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    // ZIP local file header magic bytes PK\x03\x04
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);
  });

  it('10: preserves partial artifacts and cleans up sandbox on failure', async () => {
    const tmpDir = await makeTempDir();
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(path.join(tmpDir, 'artifacts'));
    const registry = createDefaultToolRegistry();
    let destroyed = false;

    const provider: SandboxProvider = {
      name: 'mock-docker',
      async checkAvailability() {},
      async createSandbox(opts): Promise<SandboxSession> {
        const ws = path.join(tmpDir, 'sbx', opts.generationId);
        await fs.mkdir(ws, { recursive: true });
        await fs.writeFile(path.join(ws, 'partial.html'), '<p>partial</p>');
        return {
          id: `sbx_${opts.generationId}`,
          generationId: opts.generationId,
          provider: 'mock-docker',
          containerId: 'cid_fail',
          workspacePath: ws,
          status: 'ready',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      },
      async execCommand() {
        return { exitCode: 0, stdout: '', stderr: '', durationMs: 1, timedOut: false };
      },
      async startBackgroundProcess() {
        return { url: 'http://127.0.0.1:40001', hostPort: 40001, containerPort: 3000, status: 'running' };
      },
      async stopBackgroundProcess() {},
      async getLogs() {
        return { stdout: '', stderr: '' };
      },
      async getStatus() {
        return 'running';
      },
      async destroySandbox() {
        destroyed = true;
      },
    };

    const sandboxManager = new SandboxManager(provider);
    const project = await repo.createProject({
      name: 'Fail Test',
      businessSpec: {
        businessName: 'Fail Test',
        industry: 'Test',
        description: 'Desc',
        targetAudience: 'All',
        brandTone: 'Clean',
        productsOrServices: [{ name: 'Item', description: 'Desc' }],
      },
    });
    const generation = await repo.createGeneration({ projectId: project.id });

    // Create sandbox upfront to simulate partial files existing before failure
    await sandboxManager.create({ generationId: generation.id });

    const failingOrch = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 5, completionTokens: 5 },
        text: JSON.stringify({
          decision: 'fail',
          reason: 'Simulated unrecoverable failure',
        }),
      }),
    });

    const workflow = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: registry,
      sandboxManager,
      storage,
      models: { orchestrator: failingOrch },
    });

    const finalGen = await workflow.run({
      generationId: generation.id,
      projectId: project.id,
      retainSandboxOnSuccess: true, // Should still clean up on failure!
    });

    expect(finalGen.status).toBe('failed');
    expect(destroyed).toBe(true);

    const artifacts = await repo.listFileArtifacts(generation.id);
    expect(artifacts.some((a) => a.path === 'workspace/partial.html')).toBe(true);
    expect(artifacts.some((a) => a.path === 'metadata/generation-summary.json')).toBe(true);
  });

  it('regression: API repository resolves monorepo root from apps/api cwd and returns persisted generations on GET /generations', async () => {
    const tmpWorkspace = await makeTempDir('aakaar-monorepo-');
    await fs.writeFile(path.join(tmpWorkspace, 'pnpm-workspace.yaml'), 'packages:\n  - "apps/*"\n');
    const apiSubdir = path.join(tmpWorkspace, 'apps', 'api');
    await fs.mkdir(apiSubdir, { recursive: true });

    // 1. Bakery example runs from monorepo root and writes to <root>/.aakaar-data/store.json
    const rootFromExample = findWorkspaceRoot(tmpWorkspace);
    const writerRepo = new FileAakaarRepository(
      path.join(rootFromExample, '.aakaar-data', 'store.json')
    );
    const project = await writerRepo.createProject({
      name: 'Sample Bakery',
      businessSpec: {
        businessName: 'Sample Bakery',
        industry: 'Bakery',
        description: 'Sourdough',
        targetAudience: 'Locals',
        brandTone: 'Warm',
        productsOrServices: [{ name: 'Loaf', description: 'Country loaf' }],
      },
    });
    const createdGen = await writerRepo.createGeneration({
      id: 'gen_reg_test',
      projectId: project.id,
    });

    // 2. API dev server runs with cwd = <root>/apps/api and initializes FileAakaarRepository independently
    const rootFromApi = findWorkspaceRoot(apiSubdir);
    expect(rootFromApi).toBe(path.resolve(tmpWorkspace));

    const apiRepo = new FileAakaarRepository(
      path.join(rootFromApi, '.aakaar-data', 'store.json')
    );
    const app = createApiApp({
      repository: apiRepo,
      triggerWorkflow: async () => {},
    });

    const res = await app.request('/generations');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      generations: Array<{ id: string; projectName: string }>;
    };
    expect(body.generations).toHaveLength(1);
    expect(body.generations[0]?.id).toBe(createdGen.id);
    expect(body.generations[0]?.projectName).toBe('Sample Bakery');
  });
});
