export interface PrefixCopyOverride {
  /** Full destination key; replaces whatever the copy would have written there. */
  key: string;
  body: string;
  contentType?: string;
}

export interface ObjectStorageAdapter {
  putObject(key: string, body: string | Uint8Array, contentType?: string): Promise<void>;
  getObject(key: string): Promise<Uint8Array | null>;
  deleteObject(key: string): Promise<void>;
  listObjects(prefix: string): Promise<string[]>;
  /** Copies every object under `fromPrefix` to `toPrefix`, then applies `overrides` (keys are destination keys). */
  copyPrefix(fromPrefix: string, toPrefix: string, overrides?: PrefixCopyOverride[]): Promise<void>;
}

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export class InMemoryObjectStorageAdapter implements ObjectStorageAdapter {
  private readonly store = new Map<string, Uint8Array>();

  async putObject(key: string, body: string | Uint8Array): Promise<void> {
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    this.store.set(key, bytes);
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    return this.store.get(key) ?? null;
  }

  async deleteObject(key: string): Promise<void> {
    this.store.delete(key);
  }

  async listObjects(prefix: string): Promise<string[]> {
    return Array.from(this.store.keys()).filter((k) => k.startsWith(prefix));
  }

  async copyPrefix(fromPrefix: string, toPrefix: string, overrides: PrefixCopyOverride[] = []): Promise<void> {
    for (const key of await this.listObjects(fromPrefix)) {
      this.store.set(toPrefix + key.slice(fromPrefix.length), this.store.get(key)!);
    }
    for (const o of overrides) {
      this.store.set(o.key, new TextEncoder().encode(o.body));
    }
  }
}

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
  debug(message: string, meta?: Record<string, unknown>): void;
}

export class ConsoleLogger implements Logger {
  constructor(private readonly scope: string) {}

  private log(level: string, message: string, meta?: Record<string, unknown>): void {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      scope: this.scope,
      message,
      ...(meta ? { meta: redactSecrets(meta) } : {}),
    };
    const serialized = JSON.stringify(entry);
    if (level === 'error') {
      console.error(serialized);
    } else if (level === 'warn') {
      console.warn(serialized);
    } else {
      console.log(serialized);
    }
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.log('info', message, meta);
  }
  warn(message: string, meta?: Record<string, unknown>): void {
    this.log('warn', message, meta);
  }
  error(message: string, meta?: Record<string, unknown>): void {
    this.log('error', message, meta);
  }
  debug(message: string, meta?: Record<string, unknown>): void {
    this.log('debug', message, meta);
  }
}

const SECRET_KEY_PATTERN = /(?:api[-_]?key|secret|password|authorization|credential|(?:access|auth|bearer|refresh|session)[-_]?token)/i;

export function redactSecrets(input: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SECRET_KEY_PATTERN.test(key)) {
      result[key] = '[REDACTED]';
    } else if (Array.isArray(value)) {
      result[key] = value.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? redactSecrets(item as Record<string, unknown>)
          : item
      );
    } else if (value && typeof value === 'object') {
      result[key] = redactSecrets(value as Record<string, unknown>);
    } else {
      result[key] = value;
    }
  }
  return result;
}

export function sanitizeValue(value: unknown, maxStringLength = 2000): unknown {
  if (typeof value === 'string') {
    return value.length > maxStringLength
      ? `${value.slice(0, maxStringLength)}... [truncated ${value.length - maxStringLength} chars]`
      : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, maxStringLength));
  }
  if (value && typeof value === 'object') {
    const redacted = redactSecrets(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(redacted)) {
      out[k] = sanitizeValue(v, maxStringLength);
    }
    return out;
  }
  return value;
}
