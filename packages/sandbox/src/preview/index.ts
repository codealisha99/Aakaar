import { SandboxSession } from '@aakaar/shared';
import { PreviewConnectionInfo, SandboxProvider } from '../core/provider.js';
import { validateCommand } from '../terminal/index.js';

export class PreviewManager {
  private currentPreview: PreviewConnectionInfo | null = null;

  constructor(private readonly provider: SandboxProvider) {}

  async startPreview(
    session: SandboxSession,
    options?: {
      command?: string;
      args?: string[];
      containerPort?: number;
    }
  ): Promise<PreviewConnectionInfo> {
    const command = options?.command ?? 'node';
    const args = options?.args ?? ['server.mjs'];
    const containerPort = options?.containerPort ?? 3000;

    validateCommand(command, args);

    const info = await this.provider.startBackgroundProcess(session, {
      command,
      args,
      containerPort,
    });
    this.currentPreview = info;
    return info;
  }

  async stopPreview(session: SandboxSession): Promise<void> {
    await this.provider.stopBackgroundProcess(session);
    if (this.currentPreview) {
      this.currentPreview = { ...this.currentPreview, status: 'stopped' };
    }
  }

  getPreviewInfo(): PreviewConnectionInfo | null {
    return this.currentPreview;
  }
}
