export type ErrorCode =
  | 'CONFIGURATION_ERROR'
  | 'VALIDATION_ERROR'
  | 'PERMISSION_DENIED'
  | 'SANDBOX_ERROR'
  | 'PATH_TRAVERSAL'
  | 'COMMAND_NOT_ALLOWED'
  | 'DEPENDENCY_NOT_ALLOWED'
  | 'WORKFLOW_TRANSITION_ERROR'
  | 'REPAIR_LIMIT_EXCEEDED'
  | 'ITERATION_LIMIT_EXCEEDED'
  | 'PROVIDER_ERROR'
  | 'TOOL_EXECUTION_ERROR'
  | 'NOT_FOUND'
  | 'TIMEOUT_ERROR'
  | 'BUDGET_EXCEEDED'
  | 'TOOL_LOOP_ERROR';

export class AakaarError extends Error {
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;
  public override readonly cause?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    options?: { details?: Record<string, unknown>; cause?: unknown }
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.details = options?.details;
    this.cause = options?.cause;
  }
}

export class ConfigurationError extends AakaarError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('CONFIGURATION_ERROR', message, { details });
  }
}

export class ValidationError extends AakaarError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('VALIDATION_ERROR', message, { details });
  }
}

export class PermissionDeniedError extends AakaarError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('PERMISSION_DENIED', message, { details });
  }
}

export class SandboxError extends AakaarError {
  constructor(message: string, details?: Record<string, unknown>, cause?: unknown) {
    super('SANDBOX_ERROR', message, { details, cause });
  }
}

export class PathTraversalError extends AakaarError {
  constructor(path: string, details?: Record<string, unknown>) {
    super('PATH_TRAVERSAL', `Path traversal or out-of-workspace access denied: ${path}`, {
      details: { path, ...details },
    });
  }
}

export class CommandNotAllowedError extends AakaarError {
  constructor(command: string, details?: Record<string, unknown>) {
    super('COMMAND_NOT_ALLOWED', `Command is not in the approved allowlist: ${command}`, {
      details: { command, ...details },
    });
  }
}

export class DependencyNotAllowedError extends AakaarError {
  constructor(pkg: string, details?: Record<string, unknown>) {
    super('DEPENDENCY_NOT_ALLOWED', `Package is not in the approved allowlist: ${pkg}`, {
      details: { pkg, ...details },
    });
  }
}

export class WorkflowTransitionError extends AakaarError {
  constructor(from: string, to: string, details?: Record<string, unknown>) {
    super('WORKFLOW_TRANSITION_ERROR', `Invalid state transition from "${from}" to "${to}"`, {
      details: { from, to, ...details },
    });
  }
}

export class ProviderError extends AakaarError {
  constructor(message: string, details?: Record<string, unknown>, cause?: unknown) {
    super('PROVIDER_ERROR', message, { details, cause });
  }
}

export class NotFoundError extends AakaarError {
  constructor(resource: string, id: string) {
    super('NOT_FOUND', `${resource} not found: ${id}`, { details: { resource, id } });
  }
}

export class BudgetExceededError extends AakaarError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('BUDGET_EXCEEDED', message, { details });
  }
}
