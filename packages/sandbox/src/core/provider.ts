import { SandboxSession, SandboxStatus } from '@aakaar/shared';

export interface SandboxCreateOptions {
  generationId: string;
  image?: string;
  memoryMb?: number;
  cpuLimit?: number;
  timeoutMs?: number;
  networkMode?: 'none' | 'bridge';
  previewContainerPort?: number;
}

export interface ExecCommandOptions {
  command: string;
  args?: string[];
  cwd?: string;
  timeoutMs?: number;
}

export interface ExecCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

export interface PreviewConnectionInfo {
  url: string;
  hostPort: number;
  containerPort: number;
  status: 'running' | 'stopped';
}

export interface SandboxLogs {
  stdout: string;
  stderr: string;
}

export interface SandboxProvider {
  readonly name: string;
  checkAvailability(): Promise<void>;
  createSandbox(options: SandboxCreateOptions): Promise<SandboxSession>;
  execCommand(session: SandboxSession, options: ExecCommandOptions): Promise<ExecCommandResult>;
  startBackgroundProcess(
    session: SandboxSession,
    options: ExecCommandOptions & { containerPort: number }
  ): Promise<PreviewConnectionInfo>;
  stopBackgroundProcess(session: SandboxSession): Promise<void>;
  getLogs(session: SandboxSession): Promise<SandboxLogs>;
  getStatus(session: SandboxSession): Promise<SandboxStatus>;
  destroySandbox(session: SandboxSession): Promise<void>;
}
