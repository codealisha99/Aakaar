import {
  APPROVED_SANDBOX_COMMANDS,
  CommandNotAllowedError,
  DEFAULT_LIMITS,
  SandboxSession,
} from '@aakaar/shared';
import { ExecCommandResult, SandboxProvider } from '../core/provider.js';

const DANGEROUS_SHELL_CHARS = /[;&|`$<>()\\!\n\r]/;

export function validateCommand(command: string, args: string[] = []): void {
  const trimmed = command.trim();
  if (!trimmed) {
    throw new CommandNotAllowedError('(empty)');
  }
  if (DANGEROUS_SHELL_CHARS.test(trimmed)) {
    throw new CommandNotAllowedError(trimmed, { reason: 'Shell metacharacters are not allowed' });
  }
  const baseBinary = trimmed.split('/').pop() ?? trimmed;
  if (!(APPROVED_SANDBOX_COMMANDS as readonly string[]).includes(baseBinary)) {
    throw new CommandNotAllowedError(trimmed, {
      allowedCommands: APPROVED_SANDBOX_COMMANDS,
    });
  }
  for (const arg of args) {
    if (DANGEROUS_SHELL_CHARS.test(arg)) {
      throw new CommandNotAllowedError(`${trimmed} ${arg}`, {
        reason: 'Shell metacharacters in arguments are not allowed',
      });
    }
  }
}

export class SandboxTerminal {
  constructor(private readonly provider: SandboxProvider) {}

  async runApprovedCommand(
    session: SandboxSession,
    command: string,
    args: string[] = [],
    options?: { cwd?: string; timeoutMs?: number }
  ): Promise<ExecCommandResult> {
    validateCommand(command, args);
    return this.provider.execCommand(session, {
      command,
      args,
      cwd: options?.cwd,
      timeoutMs: options?.timeoutMs ?? DEFAULT_LIMITS.DEFAULT_COMMAND_TIMEOUT_MS,
    });
  }
}
