import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { DesignSpecification, Generation, ObjectStorageAdapter } from '@aakaar/shared';
import { createApiApp } from '../../apps/api/src/app.js';
import {
  FileAakaarRepository,
  FilesystemObjectStorageAdapter,
  InMemoryAakaarRepository,
} from '../../packages/database/src/index.js';

const BUSINESS_SPEC = {
  businessName: 'Mangalorian Bakery',
  industry: 'Bakery',
  description: 'Artisan sourdough',
  targetAudience: 'Local residents',
  brandTone: 'Warm',
  productsOrServices: [{ name: 'Loaf', description: 'Country sourdough' }],
};

const DESIGN = {
  version: 1,
  designDirection: 'Warm editorial',
  colorTokens: { primary: '#7C3F1D', background: '#FBF7F2' },
} as unknown as DesignSpecification;

const INDEX_HTML = '<!doctype html><html><head><title>Bakery</title></head><body><h1>Old</h1></body></html>';
const CSS = ':root { --k-primary: #7C3F1D; }\nbody { color: #222; }';

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function post(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

async function putWorkspaceFile(
  repo: InMemoryAakaarRepository,
  storage: ObjectStorageAdapter,
  generationId: string,
  artifactPath: string,
  content: string,
  contentType = 'text/html; charset=utf-8'
): Promise<void> {
  const storageKey = `generations/${generationId}/${artifactPath}`;
  await storage.putObject(storageKey, content, contentType);
  await repo.saveFileArtifact({
    generationId,
    path: artifactPath,
    storageKey,
    checksum: 'test',
    category: 'source',
    sizeBytes: Buffer.byteLength(content),
    contentType,
    createdByAgent: 'builder',
  });
}

/** A completed site version with two workspace files and a design spec. */
async function seedSite(repo: InMemoryAakaarRepository, storage: ObjectStorageAdapter) {
  const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
  const gen = await repo.createGeneration({ projectId: project.id });
  await repo.updateGenerationStatus(gen.id, 'planning');
  const parent = await repo.updateGenerationStatus(gen.id, 'completed');
  await repo.saveDesignSpecification(parent.id, DESIGN);
  await putWorkspaceFile(repo, storage, parent.id, 'workspace/index.html', INDEX_HTML);
  await putWorkspaceFile(repo, storage, parent.id, 'workspace/css/site.css', CSS, 'text/css; charset=utf-8');
  return { project, parent };
}

function makeApp(repo: InMemoryAakaarRepository, storage: ObjectStorageAdapter, triggered: unknown[] = []) {
  return createApiApp({
    repository: repo,
    storage,
    triggerWorkflow: async (params) => {
      triggered.push(params);
    },
  });
}

describe('POST /generations/:id/edits: guards', () => {
  it('returns 404 for an unknown parent and 409 while the parent is not completed', async () => {
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(await makeTempDir('edits-guard-'));
    const project = await repo.createProject({ name: 'Bakery', businessSpec: BUSINESS_SPEC });
    const pending = await repo.createGeneration({ projectId: project.id });
    const app = makeApp(repo, storage);
    const files = [{ path: 'workspace/index.html', content: 'x' }];

    expect((await app.request('/generations/gen_missing/edits', post({ files }))).status).toBe(404);
    const conflict = await app.request(`/generations/${pending.id}/edits`, post({ files }));
    expect(conflict.status).toBe(409);
    expect(((await conflict.json()) as { error: string }).error).toBe('PARENT_NOT_READY');
  });

  it('rejects malformed bodies with 400 before touching the parent', async () => {
    const repo = new InMemoryAakaarRepository();
    const app = makeApp(repo, new FilesystemObjectStorageAdapter(await makeTempDir('edits-body-')));
    expect((await app.request('/generations/gen_x/edits', post({ files: [] }))).status).toBe(400);
    expect((await app.request('/generations/gen_x/edits', post({ files: [{ path: 'workspace/a.html', content: '' }], summary: 'x'.repeat(501) }))).status).toBe(400);
  });
});

describe('POST /generations/:id/edits: path and size rules', () => {
  it('rejects paths outside workspace, traversal, non-text types, unknown files, duplicates and oversize content', async () => {
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(await makeTempDir('edits-paths-'));
    const { parent } = await seedSite(repo, storage);
    const app = makeApp(repo, storage);
    const cases: Array<{ name: string; files: Array<{ path: string; content: string }> }> = [
      { name: 'outside workspace', files: [{ path: 'index.html', content: 'x' }] },
      { name: 'traversal', files: [{ path: 'workspace/../secret.html', content: 'x' }] },
      { name: 'NUL byte', files: [{ path: 'workspace/index.html\0', content: 'x' }] },
      { name: 'binary type', files: [{ path: 'workspace/logo.png', content: 'x' }] },
      { name: 'not in parent', files: [{ path: 'workspace/new.html', content: 'x' }] },
      { name: 'duplicate', files: [{ path: 'workspace/index.html', content: 'a' }, { path: 'workspace/index.html', content: 'b' }] },
      { name: 'oversize', files: [{ path: 'workspace/index.html', content: 'a'.repeat(512 * 1024 + 1) }] },
    ];
    for (const c of cases) {
      const res = await app.request(`/generations/${parent.id}/edits`, post({ files: c.files }));
      expect(res.status, c.name).toBe(400);
      expect(((await res.json()) as { error: string }).error, c.name).toBe('VALIDATION_ERROR');
    }
  });
});

describe('POST /generations/:id/edits: success', () => {
  it('creates a completed version with copied bytes, replaced files, the design spec, and the project pointer moved', async () => {
    const repo = new InMemoryAakaarRepository();
    const storage = new FilesystemObjectStorageAdapter(await makeTempDir('edits-ok-'));
    const { project, parent } = await seedSite(repo, storage);
    const triggered: unknown[] = [];
    const app = makeApp(repo, storage, triggered);

    const newHtml = INDEX_HTML.replace('Old', 'New');
    const res = await app.request(
      `/generations/${parent.id}/edits`,
      post({ files: [{ path: 'workspace/index.html', content: newHtml }], summary: 'Edited 1 text' })
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { generationId: string; projectId: string; parentGenerationId: string; status: string };
    expect(body).toMatchObject({ projectId: project.id, parentGenerationId: parent.id, status: 'completed' });
    expect(triggered).toHaveLength(0);

    const version = (await repo.getGeneration(body.generationId)) as Generation;
    expect(version).toMatchObject({ status: 'completed', parentGenerationId: parent.id, revisionRequest: 'Edited 1 text' });
    expect(version.completedAt).toBeDefined();
    expect((await repo.getProject(project.id))?.currentGenerationId).toBe(version.id);

    const decode = async (key: string) => Buffer.from((await storage.getObject(key)) ?? new Uint8Array()).toString('utf8');
    expect(await decode(`generations/${version.id}/workspace/index.html`)).toBe(newHtml);
    expect(await decode(`generations/${version.id}/workspace/css/site.css`)).toBe(CSS);
    expect(await decode(`generations/${parent.id}/workspace/index.html`)).toBe(INDEX_HTML);

    const artifacts = await repo.listFileArtifacts(version.id);
    expect(artifacts.map((a) => a.path).sort()).toEqual(['workspace/css/site.css', 'workspace/index.html']);
    expect(artifacts.every((a) => a.storageKey?.startsWith(`generations/${version.id}/`))).toBe(true);
    expect(artifacts.find((a) => a.path === 'workspace/index.html')?.sizeBytes).toBe(Buffer.byteLength(newHtml));

    expect(await repo.getDesignSpecification(version.id)).toMatchObject({ designDirection: 'Warm editorial' });
  });

  it('defaults the revision request to "Manual edits" and survives a FileAakaarRepository reload', async () => {
    const dir = await makeTempDir('edits-file-');
    const file = path.join(dir, 'store.json');
    const repo = new FileAakaarRepository(file);
    const storage = new FilesystemObjectStorageAdapter(path.join(dir, 'artifacts'));
    const { project, parent } = await seedSite(repo, storage);
    const app = makeApp(repo, storage);

    const res = await app.request(
      `/generations/${parent.id}/edits`,
      post({ files: [{ path: 'workspace/css/site.css', content: CSS.replace('#7C3F1D', '#123456') }] })
    );
    const { generationId } = (await res.json()) as { generationId: string };

    const reloaded = new FileAakaarRepository(file);
    expect(await reloaded.getGeneration(generationId)).toMatchObject({
      status: 'completed',
      parentGenerationId: parent.id,
      revisionRequest: 'Manual edits',
    });
    expect((await reloaded.getProject(project.id))?.currentGenerationId).toBe(generationId);
    expect((await reloaded.listFileArtifacts(generationId)).map((a) => a.path).sort()).toEqual([
      'workspace/css/site.css',
      'workspace/index.html',
    ]);
    expect(await reloaded.getDesignSpecification(generationId)).not.toBeNull();
  });
});
