import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  resolveSandboxPath,
  SandboxFilesystem,
  SandboxManager,
  validateApprovedPackages,
  validateCommand,
  type SandboxProvider,
} from '../../packages/sandbox/src/index.js';
import {
  CommandNotAllowedError,
  DependencyNotAllowedError,
  PathTraversalError,
  SandboxSession,
} from '@aakaar/shared';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-sbx-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('Sandbox Security, Filesystem & Lifecycle', () => {
  it('blocks path traversal, absolute paths, and null bytes', () => {
    const root = '/tmp/aakaar-workspace/gen-1';
    expect(() => resolveSandboxPath(root, '../etc/passwd')).toThrow(PathTraversalError);
    expect(() => resolveSandboxPath(root, 'src/../../secret.txt')).toThrow(PathTraversalError);
    expect(() => resolveSandboxPath(root, '/etc/passwd')).toThrow(PathTraversalError);
    expect(() => resolveSandboxPath(root, 'index.html\0.png')).toThrow(PathTraversalError);

    const safe = resolveSandboxPath(root, 'src/components/Header.tsx');
    expect(safe).toBe(path.resolve(root, 'src/components/Header.tsx'));
  });

  it('reads, writes, edits, lists, and deletes files strictly within workspace', async () => {
    const root = await makeTempDir();
    const sbxFs = new SandboxFilesystem(root);

    await sbxFs.writeFile('src/index.html', '<h1>Hello</h1>');
    expect(await sbxFs.readFile('src/index.html')).toBe('<h1>Hello</h1>');

    const edited = await sbxFs.editFile('src/index.html', 'Hello', 'Aakaar');
    expect(edited.replaced).toBe(true);
    expect(await sbxFs.readFile('src/index.html')).toBe('<h1>Aakaar</h1>');

    const tree = await sbxFs.inspectTree();
    expect(tree).toContain('src/index.html');

    await sbxFs.deleteFile('src/index.html');
    expect(await sbxFs.exists('src/index.html')).toBe(false);
  });

  it('enforces command allowlist and blocks shell metacharacters', () => {
    expect(() => validateCommand('npm', ['run', 'build'])).not.toThrow();
    expect(() => validateCommand('node', ['server.mjs'])).not.toThrow();

    expect(() => validateCommand('rm', ['-rf', '/'])).toThrow(CommandNotAllowedError);
    expect(() => validateCommand('curl', ['https://evil.test'])).toThrow(CommandNotAllowedError);
    expect(() => validateCommand('npm', ['install; cat /etc/passwd'])).toThrow(CommandNotAllowedError);
    expect(() => validateCommand('node', ['$(whoami)'])).toThrow(CommandNotAllowedError);
  });

  it('enforces approved package allowlist', () => {
    expect(() => validateApprovedPackages(['react', 'lucide-react', 'zod@3.24.1'])).not.toThrow();
    expect(() => validateApprovedPackages(['malicious-pkg'])).toThrow(DependencyNotAllowedError);
  });

  it('manages sandbox lifecycle create -> status -> destroy via provider interface', async () => {
    const root = await makeTempDir();
    let destroyed = false;

    const mockProvider: SandboxProvider = {
      name: 'mock-docker',
      async checkAvailability() {},
      async createSandbox(opts): Promise<SandboxSession> {
        return {
          id: `sbx_${opts.generationId}`,
          generationId: opts.generationId,
          provider: 'mock-docker',
          containerId: 'cid_123',
          workspacePath: path.join(root, opts.generationId),
          status: 'ready',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      },
      async execCommand() {
        return { exitCode: 0, stdout: 'ok', stderr: '', durationMs: 5, timedOut: false };
      },
      async startBackgroundProcess() {
        return { url: 'http://127.0.0.1:45678', hostPort: 45678, containerPort: 3000, status: 'running' };
      },
      async stopBackgroundProcess() {},
      async getLogs() {
        return { stdout: 'running', stderr: '' };
      },
      async getStatus() {
        return destroyed ? 'destroyed' : 'running';
      },
      async destroySandbox() {
        destroyed = true;
      },
    };

    const manager = new SandboxManager(mockProvider);
    const managed = await manager.create({ generationId: 'gen_lifecycle' });
    expect(managed.session.status).toBe('ready');
    expect(await manager.getStatus('gen_lifecycle')).toBe('running');

    await manager.destroy('gen_lifecycle');
    expect(destroyed).toBe(true);
    expect(manager.has('gen_lifecycle')).toBe(false);
  });
});
