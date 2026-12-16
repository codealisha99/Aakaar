import {
  APPROVED_PACKAGES,
  DEFAULT_LIMITS,
  DependencyNotAllowedError,
  SandboxSession,
} from '@aakaar/shared';
import { ExecCommandResult } from '../core/provider.js';
import { SandboxTerminal } from '../terminal/index.js';

export interface BuildResult {
  success: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export function validateApprovedPackages(packages: string[]): void {
  for (const rawPkg of packages) {
    // Strip optional version specifier like react@18.2.0 or @types/react@18.0.0
    const pkgName = rawPkg.startsWith('@')
      ? `@${rawPkg.slice(1).split('@')[0]}`
      : rawPkg.split('@')[0] ?? '';

    if (!(APPROVED_PACKAGES as readonly string[]).includes(pkgName)) {
      throw new DependencyNotAllowedError(rawPkg, {
        approvedPackages: APPROVED_PACKAGES,
      });
    }
  }
}

export class BuildManager {
  private lastBuildResult: BuildResult | null = null;

  constructor(private readonly terminal: SandboxTerminal) {}

  async installDependencies(
    session: SandboxSession,
    packages: string[]
  ): Promise<ExecCommandResult> {
    validateApprovedPackages(packages);
    if (packages.length === 0) {
      return { exitCode: 0, stdout: 'No packages to install.', stderr: '', durationMs: 0, timedOut: false };
    }
    return this.terminal.runApprovedCommand(
      session,
      'npm',
      ['install', '--no-audit', '--no-fund', ...packages],
      { timeoutMs: DEFAULT_LIMITS.DEFAULT_BUILD_TIMEOUT_MS }
    );
  }

  async runBuild(session: SandboxSession, buildScript = 'build'): Promise<BuildResult> {
    const result = await this.terminal.runApprovedCommand(
      session,
      'npm',
      ['run', buildScript],
      { timeoutMs: DEFAULT_LIMITS.DEFAULT_BUILD_TIMEOUT_MS }
    );
    this.lastBuildResult = {
      success: result.exitCode === 0 && !result.timedOut,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
    };
    return this.lastBuildResult;
  }

  getLastBuildResult(): BuildResult | null {
    return this.lastBuildResult;
  }
}
