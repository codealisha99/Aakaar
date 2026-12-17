import {
  ConsoleLogger,
  Logger,
  SandboxError,
  SandboxSession,
  SandboxStatus,
} from '@aakaar/shared';
import { BuildManager } from '../build/index.js';
import { SandboxFilesystem } from '../filesystem/index.js';
import { PreviewManager } from '../preview/index.js';
import { SandboxTerminal } from '../terminal/index.js';
import { SandboxCreateOptions, SandboxLogs, SandboxProvider } from './provider.js';

export interface ManagedSandbox {
  session: SandboxSession;
  filesystem: SandboxFilesystem;
  terminal: SandboxTerminal;
  build: BuildManager;
  preview: PreviewManager;
}

export class SandboxManager {
  private readonly sessions = new Map<string, ManagedSandbox>();
  private readonly logger: Logger;

  constructor(
    private readonly provider: SandboxProvider,
    logger?: Logger
  ) {
    this.logger = logger ?? new ConsoleLogger('SandboxManager');
  }

  get providerName(): string {
    return this.provider.name;
  }

  async create(options: SandboxCreateOptions): Promise<ManagedSandbox> {
    const existing = this.sessions.get(options.generationId);
    if (existing && existing.session.status !== 'destroyed') {
      return existing;
    }

    this.logger.info('Creating sandbox', {
      generationId: options.generationId,
      provider: this.provider.name,
    });

    const session = await this.provider.createSandbox(options);
    const filesystem = new SandboxFilesystem(session.workspacePath);
    await filesystem.ensureWorkspaceRoot();

    const terminal = new SandboxTerminal(this.provider);
    const build = new BuildManager(terminal);
    const preview = new PreviewManager(this.provider);

    const managed: ManagedSandbox = {
      session,
      filesystem,
      terminal,
      build,
      preview,
    };

    this.sessions.set(options.generationId, managed);
    return managed;
  }

  get(generationId: string): ManagedSandbox {
    const managed = this.sessions.get(generationId);
    if (!managed) {
      throw new SandboxError(`No active sandbox found for generation: ${generationId}`, {
        generationId,
      });
    }
    return managed;
  }

  has(generationId: string): boolean {
    return this.sessions.has(generationId);
  }

  async getStatus(generationId: string): Promise<SandboxStatus> {
    const managed = this.get(generationId);
    return this.provider.getStatus(managed.session);
  }

  async getLogs(generationId: string): Promise<SandboxLogs> {
    const managed = this.get(generationId);
    return this.provider.getLogs(managed.session);
  }

  async stop(generationId: string): Promise<void> {
    const managed = this.get(generationId);
    this.logger.info('Stopping sandbox preview', { generationId, containerId: managed.session.containerId });
    await managed.preview.stopPreview(managed.session);
    managed.session.status = 'stopped';
    managed.session.updatedAt = new Date().toISOString();
  }

  async restart(generationId: string) {
    const managed = this.get(generationId);
    const prev = managed.preview.getPreviewInfo();
    this.logger.info('Restarting sandbox preview', { generationId, containerId: managed.session.containerId });
    const info = await managed.preview.startPreview(managed.session, {
      containerPort: prev?.containerPort ?? 3000,
    });
    managed.session.status = 'running';
    managed.session.previewUrl = info.url;
    managed.session.previewPort = info.hostPort;
    managed.session.updatedAt = new Date().toISOString();
    return info;
  }

  async destroy(generationId: string): Promise<void> {
    const managed = this.sessions.get(generationId);
    if (!managed) return;

    this.logger.info('Destroying sandbox', { generationId, containerId: managed.session.containerId });
    await this.provider.destroySandbox(managed.session);
    managed.session.status = 'destroyed';
    managed.session.destroyedAt = new Date().toISOString();
    this.sessions.delete(generationId);
  }

  async cleanupAbandoned(maxAgeMs: number): Promise<string[]> {
    const now = Date.now();
    const cleaned: string[] = [];
    for (const [generationId, managed] of this.sessions.entries()) {
      const createdMs = new Date(managed.session.createdAt).getTime();
      if (now - createdMs > maxAgeMs) {
        await this.destroy(generationId);
        cleaned.push(generationId);
      }
    }
    return cleaned;
  }
}
