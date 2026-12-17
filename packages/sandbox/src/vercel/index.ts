import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Sandbox, type Command } from '@vercel/sandbox';
import {
  DEFAULT_LIMITS,
  SandboxError,
  SandboxSession,
  SandboxStatus,
  ValidationError,
} from '@aakaar/shared';
import {
  ExecCommandOptions,
  ExecCommandResult,
  PreviewConnectionInfo,
  SandboxCreateOptions,
  SandboxLogs,
  SandboxProvider,
} from '../core/provider.js';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const REMOTE_ROOT = '/vercel/sandbox/workspace';
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.next']);

interface RemoteState {
  sandbox: Sandbox;
  pushed: Map<string, string>; // relative path -> sha256 last uploaded
  background?: Command;
}

/**
 * Hosted SandboxProvider backed by Vercel Sandbox (Firecracker microVMs).
 *
 * Agents keep writing to a local workspace (SandboxFilesystem contract); before each
 * command the changed files are pushed to the VM. Generated code only ever runs in the VM.
 * Auth: VERCEL_OIDC_TOKEN (automatic on Vercel) or VERCEL_TOKEN + VERCEL_TEAM_ID + VERCEL_PROJECT_ID.
 */
export class VercelSandboxProvider implements SandboxProvider {
  public readonly name = 'vercel-sandbox';
  private readonly states = new Map<string, RemoteState>();
  private readonly workspaceBaseDir: string;

  constructor(options: { workspaceBaseDir?: string } = {}) {
    this.workspaceBaseDir = path.resolve(
      options.workspaceBaseDir ?? path.join(os.tmpdir(), 'aakaar-sandboxes')
    );
  }

  async checkAvailability(): Promise<void> {
    // On Vercel the SDK reads the OIDC token from the request context, not process.env.
    const hasOidc = Boolean(process.env.VERCEL_OIDC_TOKEN) || process.env.VERCEL === '1';
    const hasToken = Boolean(
      process.env.VERCEL_TOKEN && process.env.VERCEL_TEAM_ID && process.env.VERCEL_PROJECT_ID
    );
    if (!hasOidc && !hasToken) {
      throw new SandboxError(
        'Vercel Sandbox credentials missing: set VERCEL_OIDC_TOKEN (vercel env pull) or VERCEL_TOKEN + VERCEL_TEAM_ID + VERCEL_PROJECT_ID.'
      );
    }
  }

  async createSandbox(options: SandboxCreateOptions): Promise<SandboxSession> {
    if (!SAFE_ID_PATTERN.test(options.generationId)) {
      throw new ValidationError(`Invalid generationId for sandbox: "${options.generationId}"`);
    }
    await this.checkAvailability();

    const workspacePath = path.join(this.workspaceBaseDir, options.generationId);
    await fs.mkdir(workspacePath, { recursive: true });

    const port = options.previewContainerPort ?? 3000;
    let sandbox: Sandbox;
    try {
      sandbox = await Sandbox.create({
        ports: [port],
        timeout: Math.max(options.timeoutMs ?? 0, 30 * 60 * 1000),
        persistent: false,
        resources: { vcpus: 2 },
        tags: { app: 'aakaar', generation: options.generationId.slice(0, 60) },
      });
      await sandbox.runCommand('mkdir', ['-p', REMOTE_ROOT]);
    } catch (error) {
      throw new SandboxError(
        `Failed to create Vercel Sandbox: ${error instanceof Error ? error.message : String(error)}`,
        { generationId: options.generationId },
        error
      );
    }

    this.states.set(options.generationId, { sandbox, pushed: new Map() });
    const now = new Date().toISOString();
    return {
      id: `sbx_${options.generationId}`,
      generationId: options.generationId,
      provider: this.name,
      containerId: sandbox.name,
      workspacePath,
      status: 'ready',
      createdAt: now,
      updatedAt: now,
    };
  }

  private state(session: SandboxSession): RemoteState {
    const s = this.states.get(session.generationId);
    if (!s) {
      throw new SandboxError('No active Vercel sandbox for session', { sessionId: session.id });
    }
    return s;
  }

  /** Upload files whose content changed since the last push. */
  private async sync(session: SandboxSession): Promise<void> {
    const s = this.state(session);
    const files = await collectFiles(session.workspacePath);
    const changed: { path: string; content: Buffer }[] = [];
    for (const rel of files) {
      const content = await fs.readFile(path.join(session.workspacePath, rel));
      const hash = createHash('sha256').update(content).digest('hex');
      if (s.pushed.get(rel) !== hash) {
        changed.push({ path: `${REMOTE_ROOT}/${rel}`, content });
        s.pushed.set(rel, hash);
      }
    }
    if (changed.length > 0) {
      await s.sandbox.writeFiles(changed);
    }
  }

  private remoteCwd(cwd?: string): string {
    return cwd ? `${REMOTE_ROOT}/${cwd.replace(/^\/+/, '')}` : REMOTE_ROOT;
  }

  async execCommand(session: SandboxSession, options: ExecCommandOptions): Promise<ExecCommandResult> {
    const s = this.state(session);
    await this.sync(session);
    const timeoutMs = options.timeoutMs ?? DEFAULT_LIMITS.DEFAULT_COMMAND_TIMEOUT_MS;
    const start = Date.now();
    try {
      const result = await s.sandbox.runCommand({
        cmd: options.command,
        args: options.args ?? [],
        cwd: this.remoteCwd(options.cwd),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const [stdout, stderr] = await Promise.all([result.stdout(), result.stderr()]);
      return { exitCode: result.exitCode, stdout, stderr, durationMs: Date.now() - start, timedOut: false };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return {
        exitCode: timedOut ? 124 : 1,
        stdout: '',
        stderr: timedOut ? `Command timed out after ${timeoutMs}ms` : String(error),
        durationMs: Date.now() - start,
        timedOut,
      };
    }
  }

  async startBackgroundProcess(
    session: SandboxSession,
    options: ExecCommandOptions & { containerPort: number }
  ): Promise<PreviewConnectionInfo> {
    const s = this.state(session);
    await this.stopBackgroundProcess(session);
    await this.sync(session);
    s.background = await s.sandbox.runCommand({
      cmd: options.command,
      args: options.args ?? [],
      cwd: this.remoteCwd(options.cwd),
      detached: true,
    });
    const url = s.sandbox.domain(options.containerPort);
    await waitForHttp(url, 20_000);
    return { url, hostPort: 443, containerPort: options.containerPort, status: 'running' };
  }

  async stopBackgroundProcess(session: SandboxSession): Promise<void> {
    const s = this.states.get(session.generationId);
    if (!s?.background) return;
    await s.background.kill('SIGTERM').catch(() => undefined);
    s.background = undefined;
  }

  async getLogs(session: SandboxSession): Promise<SandboxLogs> {
    const bg = this.states.get(session.generationId)?.background;
    if (!bg) return { stdout: '', stderr: '' };
    // ponytail: logs only readable once the detached process exits; stream via cmd.logs() if live tailing matters
    return { stdout: '', stderr: '' };
  }

  async getStatus(session: SandboxSession): Promise<SandboxStatus> {
    return this.states.has(session.generationId) ? 'running' : 'destroyed';
  }

  async destroySandbox(session: SandboxSession): Promise<void> {
    const s = this.states.get(session.generationId);
    this.states.delete(session.generationId);
    if (s) {
      await s.sandbox.stop().catch(() => undefined);
      await s.sandbox.delete().catch(() => undefined);
    }
    await fs.rm(session.workspacePath, { recursive: true, force: true });
  }
}

async function collectFiles(root: string, dir = root): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...(await collectFiles(root, full)));
    } else if (entry.isFile()) {
      out.push(path.relative(root, full).split(path.sep).join('/'));
    }
  }
  return out;
}

async function waitForHttp(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await fetch(url, { signal: AbortSignal.timeout(3000) })
      .then((r) => r.status < 500)
      .catch(() => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 750));
  }
  // Preview may still come up; QA will report if it doesn't.
}
