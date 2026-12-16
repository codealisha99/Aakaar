import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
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

const execFileAsync = promisify(execFile);

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export interface DockerSandboxProviderOptions {
  workspaceBaseDir?: string;
  defaultImage?: string;
  dockerBinary?: string;
  cleanupWorkspaceOnDestroy?: boolean;
}

export class DockerSandboxProvider implements SandboxProvider {
  public readonly name = 'docker';
  private readonly workspaceBaseDir: string;
  private readonly defaultImage: string;
  private readonly dockerBinary: string;
  private readonly cleanupWorkspaceOnDestroy: boolean;

  constructor(options: DockerSandboxProviderOptions = {}) {
    this.workspaceBaseDir = path.resolve(
      options.workspaceBaseDir ?? path.join(process.cwd(), '.aakaar-sandboxes')
    );
    this.defaultImage = options.defaultImage ?? process.env.AAKAAR_SANDBOX_IMAGE ?? 'node:20-alpine';
    this.dockerBinary = options.dockerBinary ?? 'docker';
    this.cleanupWorkspaceOnDestroy = options.cleanupWorkspaceOnDestroy ?? true;
  }

  private assertSafeGenerationId(generationId: string): void {
    if (!SAFE_ID_PATTERN.test(generationId)) {
      throw new ValidationError(`Invalid generationId for sandbox: "${generationId}"`);
    }
  }

  private async runDocker(
    args: string[],
    timeoutMs: number = DEFAULT_LIMITS.DEFAULT_COMMAND_TIMEOUT_MS
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    try {
      const { stdout, stderr } = await execFileAsync(this.dockerBinary, args, {
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
      });
      return { stdout, stderr, exitCode: 0 };
    } catch (error) {
      const err = error as {
        code?: string | number;
        killed?: boolean;
        signal?: string;
        stdout?: string;
        stderr?: string;
        message?: string;
      };
      if (err.code === 'ENOENT') {
        throw new SandboxError(
          'Docker CLI was not found on PATH. Install Docker Desktop or Docker Engine and ensure `docker` is accessible. Aakaar never falls back to running generated code on the host.',
          { dockerBinary: this.dockerBinary },
          error
        );
      }
      if (typeof err.code === 'number') {
        return {
          stdout: err.stdout ?? '',
          stderr: err.stderr ?? err.message ?? '',
          exitCode: err.code,
        };
      }
      if (err.killed || err.signal === 'SIGTERM') {
        return {
          stdout: err.stdout ?? '',
          stderr: `${err.stderr ?? ''}\nCommand timed out after ${timeoutMs}ms`.trim(),
          exitCode: 124,
        };
      }
      throw new SandboxError(
        `Docker execution failed: ${err.message ?? String(error)}`,
        { args },
        error
      );
    }
  }

  async checkAvailability(): Promise<void> {
    const res = await this.runDocker(['info', '--format', '{{.ServerVersion}}'], 10_000);
    if (res.exitCode !== 0) {
      throw new SandboxError(
        `Docker daemon is not available (exit ${res.exitCode}): ${res.stderr.trim()}. Start Docker Desktop or the Docker service before creating a sandbox. Aakaar will not fall back to host execution.`,
        { stderr: res.stderr }
      );
    }
  }

  async createSandbox(options: SandboxCreateOptions): Promise<SandboxSession> {
    this.assertSafeGenerationId(options.generationId);
    await this.checkAvailability();

    const workspacePath = path.join(this.workspaceBaseDir, options.generationId);
    await fs.mkdir(workspacePath, { recursive: true });

    const containerName = `aakaar-sbx-${options.generationId}-${Date.now()}`;
    const memoryMb = options.memoryMb ?? DEFAULT_LIMITS.DEFAULT_SANDBOX_MEMORY_MB;
    const cpuLimit = options.cpuLimit ?? DEFAULT_LIMITS.DEFAULT_SANDBOX_CPU_LIMIT;
    const image = options.image ?? this.defaultImage;
    const networkMode = options.networkMode ?? 'none';

    const dockerArgs: string[] = [
      'run',
      '-d',
      '--name',
      containerName,
      '--user',
      '1000:1000',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges:true',
      '--memory',
      `${memoryMb}m`,
      '--cpus',
      String(cpuLimit),
      '--pids-limit',
      '128',
      '--network',
      networkMode,
      '-v',
      `${workspacePath}:/workspace`,
      '-w',
      '/workspace',
    ];

    if (options.previewContainerPort && networkMode === 'bridge') {
      dockerArgs.push('-p', `127.0.0.1:0:${options.previewContainerPort}`);
    }

    dockerArgs.push(image, 'sleep', 'infinity');

    const res = await this.runDocker(dockerArgs, 30_000);
    if (res.exitCode !== 0) {
      throw new SandboxError(
        `Failed to start Docker sandbox container: ${res.stderr.trim()}`,
        { generationId: options.generationId, exitCode: res.exitCode }
      );
    }

    const containerId = res.stdout.trim();
    const now = new Date().toISOString();

    return {
      id: `sbx_${options.generationId}`,
      generationId: options.generationId,
      provider: this.name,
      containerId,
      workspacePath,
      status: 'ready',
      createdAt: now,
      updatedAt: now,
    };
  }

  async execCommand(session: SandboxSession, options: ExecCommandOptions): Promise<ExecCommandResult> {
    if (!session.containerId) {
      throw new SandboxError('Sandbox session has no containerId', { sessionId: session.id });
    }
    const timeoutMs = options.timeoutMs ?? DEFAULT_LIMITS.DEFAULT_COMMAND_TIMEOUT_MS;
    const start = Date.now();

    const execArgs = ['exec'];
    if (options.cwd) {
      execArgs.push('-w', `/workspace/${options.cwd.replace(/^\/+/, '')}`);
    }
    execArgs.push(session.containerId, options.command, ...(options.args ?? []));

    const res = await this.runDocker(execArgs, timeoutMs);
    const durationMs = Date.now() - start;

    return {
      exitCode: res.exitCode,
      stdout: res.stdout,
      stderr: res.stderr,
      durationMs,
      timedOut: res.exitCode === 124,
    };
  }

  async startBackgroundProcess(
    session: SandboxSession,
    options: ExecCommandOptions & { containerPort: number }
  ): Promise<PreviewConnectionInfo> {
    if (!session.containerId) {
      throw new SandboxError('Sandbox session has no containerId', { sessionId: session.id });
    }

    const execArgs = ['exec', '-d'];
    if (options.cwd) {
      execArgs.push('-w', `/workspace/${options.cwd.replace(/^\/+/, '')}`);
    }
    execArgs.push(session.containerId, options.command, ...(options.args ?? []));

    const startRes = await this.runDocker(execArgs, 15_000);
    if (startRes.exitCode !== 0) {
      throw new SandboxError(
        `Failed to start preview process in sandbox: ${startRes.stderr.trim()}`,
        { sessionId: session.id }
      );
    }

    const portRes = await this.runDocker(
      ['port', session.containerId, String(options.containerPort)],
      10_000
    );
    if (portRes.exitCode !== 0 || !portRes.stdout.trim()) {
      throw new SandboxError(
        `Preview port ${options.containerPort} is not published. Ensure the sandbox was created with networkMode: "bridge" and previewContainerPort: ${options.containerPort}.`,
        { sessionId: session.id, stderr: portRes.stderr }
      );
    }

    // Output looks like: "127.0.0.1:54321"
    const firstLine = portRes.stdout.trim().split('\n')[0] ?? '';
    const hostPortStr = firstLine.split(':').pop() ?? '';
    const hostPort = Number.parseInt(hostPortStr, 10);
    if (!Number.isFinite(hostPort)) {
      throw new SandboxError(`Could not parse published host port from "${firstLine}"`);
    }

    return {
      url: `http://127.0.0.1:${hostPort}`,
      hostPort,
      containerPort: options.containerPort,
      status: 'running',
    };
  }

  async stopBackgroundProcess(session: SandboxSession): Promise<void> {
    if (!session.containerId) return;
    await this.runDocker(['exec', session.containerId, 'pkill', '-f', 'node'], 10_000);
  }

  async getLogs(session: SandboxSession): Promise<SandboxLogs> {
    if (!session.containerId) {
      return { stdout: '', stderr: '' };
    }
    const res = await this.runDocker(['logs', '--tail', '200', session.containerId], 10_000);
    return { stdout: res.stdout, stderr: res.stderr };
  }

  async getStatus(session: SandboxSession): Promise<SandboxStatus> {
    if (!session.containerId) return 'destroyed';
    const res = await this.runDocker(
      ['inspect', '-f', '{{.State.Running}}', session.containerId],
      10_000
    );
    if (res.exitCode !== 0) return 'destroyed';
    return res.stdout.trim() === 'true' ? 'running' : 'stopped';
  }

  async destroySandbox(session: SandboxSession): Promise<void> {
    if (session.containerId) {
      await this.runDocker(['rm', '-f', session.containerId], 15_000);
    }
    if (this.cleanupWorkspaceOnDestroy && session.workspacePath) {
      await fs.rm(session.workspacePath, { recursive: true, force: true });
    }
  }
}
