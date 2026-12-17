import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export interface MigrationSqlExecutor {
  (query: string, params?: unknown[]): Promise<unknown>;
}

export interface MigrationTransactionExecutor {
  (
    statements: Array<{ query: string; params?: unknown[] }>,
    options?: { signal?: AbortSignal }
  ): Promise<void>;
}

export class MigrationLockLostError extends Error {
  constructor(message = 'Migration lock ownership was lost.') {
    super(message);
    this.name = 'MigrationLockLostError';
  }
}

export interface AppliedMigrationRecord {
  id: string;
  checksum: string;
}

export interface MigrationRunResult {
  applied: string[];
  skipped: string[];
  totalStatementsExecuted: number;
}

const DEFAULT_LOCK_TTL_MS = 60_000;

/**
 * Splits PostgreSQL DDL into individual statements while respecting single-quoted
 * string literals, double-quoted identifiers, `--` line comments, and `/* ... *\/`
 * block comments. Explicitly rejects unsupported constructs such as dollar-quoted
 * blocks (`$$` / `$tag$`), `COPY ... FROM stdin`, and manual transaction control.
 */
export function splitSqlStatements(ddl: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < ddl.length; i++) {
    const ch = ddl[i]!;
    const next = ddl[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (inSingleQuote) {
      current += ch;
      if (ch === "'") {
        if (next === "'") {
          current += next;
          i++;
        } else {
          inSingleQuote = false;
        }
      }
      continue;
    }

    if (inDoubleQuote) {
      current += ch;
      if (ch === '"') {
        if (next === '"') {
          current += next;
          i++;
        } else {
          inDoubleQuote = false;
        }
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      current += ch;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      current += ch;
      continue;
    }

    if (ch === '$') {
      const rest = ddl.slice(i);
      const dollarMatch = rest.match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (dollarMatch) {
        throw new Error(
          `Unsupported SQL construct in migration: dollar-quoted block (${dollarMatch[0]}) is not supported by the restricted migration splitter.`
        );
      }
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed) {
        assertSupportedStatement(trimmed);
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  if (inSingleQuote || inDoubleQuote || inBlockComment) {
    throw new Error('Malformed SQL migration: unterminated quote or block comment.');
  }

  const trailing = current.trim();
  if (trailing) {
    assertSupportedStatement(trailing);
    statements.push(trailing);
  }

  return statements;
}

function assertSupportedStatement(statement: string): void {
  const normalized = statement.replace(/\s+/g, ' ').trim().toUpperCase();
  if (
    normalized === 'BEGIN' ||
    normalized === 'BEGIN TRANSACTION' ||
    normalized === 'COMMIT' ||
    normalized === 'ROLLBACK'
  ) {
    throw new Error(
      `Unsupported SQL construct in migration: explicit transaction statement "${normalized}" is not allowed inside migration files.`
    );
  }
  if (/^COPY\b[\s\S]*\bFROM\s+STDIN\b/i.test(statement)) {
    throw new Error(
      'Unsupported SQL construct in migration: COPY ... FROM stdin is not supported.'
    );
  }
}

export function computeMigrationChecksum(ddl: string): string {
  return createHash('sha256').update(ddl, 'utf8').digest('hex');
}

export async function renewMigrationLock(options: {
  executeSql: MigrationSqlExecutor;
  lockOwnerId: string;
  lockTtlMs?: number;
}): Promise<void> {
  const { executeSql, lockOwnerId, lockTtlMs = DEFAULT_LOCK_TTL_MS } = options;
  const rows = (await executeSql(
    `
    UPDATE schema_migration_lock
    SET expires_at = NOW() + ($2::double precision * INTERVAL '1 millisecond')
    WHERE id = 'global' AND owner_id = $1
    RETURNING owner_id
    `,
    [lockOwnerId, lockTtlMs]
  )) as Array<{ owner_id: string }> | undefined;

  if (!Array.isArray(rows) || rows[0]?.owner_id !== lockOwnerId) {
    throw new MigrationLockLostError(
      `Migration lock ownership lost for owner "${lockOwnerId}".`
    );
  }
}

/**
 * Applies all *.sql migrations in lexicographical order, tracking applied files
 * in `schema_migrations` and coordinating concurrency via a lease row in
 * `schema_migration_lock` (compatible with stateless Neon HTTP requests).
 */
export async function runMigrations(options: {
  executeSql: MigrationSqlExecutor;
  executeTransaction?: MigrationTransactionExecutor;
  migrationsDir: string;
  lockTtlMs?: number;
  heartbeatIntervalMs?: number;
  lockOwnerId?: string;
  logger?: { info: (msg: string) => void };
}): Promise<MigrationRunResult> {
  const {
    executeSql,
    executeTransaction,
    migrationsDir,
    lockTtlMs = DEFAULT_LOCK_TTL_MS,
    heartbeatIntervalMs = Math.max(50, Math.floor(lockTtlMs / 3)),
    lockOwnerId = randomUUID(),
    logger,
  } = options;

  await executeSql(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await executeSql(`
    CREATE TABLE IF NOT EXISTS schema_migration_lock (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL
    )
  `);

  const lockRows = (await executeSql(
    `
    INSERT INTO schema_migration_lock (id, owner_id, acquired_at, expires_at)
    VALUES ('global', $1, NOW(), NOW() + ($2::double precision * INTERVAL '1 millisecond'))
    ON CONFLICT (id) DO UPDATE
      SET owner_id = EXCLUDED.owner_id,
          acquired_at = NOW(),
          expires_at = EXCLUDED.expires_at
    WHERE schema_migration_lock.expires_at < NOW()
    RETURNING owner_id
    `,
    [lockOwnerId, lockTtlMs]
  )) as Array<{ owner_id: string }> | undefined;

  if (!Array.isArray(lockRows) || lockRows[0]?.owner_id !== lockOwnerId) {
    throw new Error(
      'Migration lock is currently held by another active migration process. Refusing concurrent execution.'
    );
  }

  let stopped = false;
  let inFlightRenewal: Promise<void> | null = null;
  let lockLostError: MigrationLockLostError | null = null;
  const heartbeatAbortController = new AbortController();

  const recordLockLoss = (err: unknown): MigrationLockLostError => {
    const lost =
      err instanceof MigrationLockLostError
        ? err
        : new MigrationLockLostError(
            `Migration lock renewal failed: ${err instanceof Error ? err.message : String(err)}`
          );
    if (!lockLostError) {
      lockLostError = lost;
      heartbeatAbortController.abort(lost);
    }
    return lockLostError;
  };

  const runSerializedRenewal = async (): Promise<void> => {
    if (lockLostError) {
      throw lockLostError;
    }
    if (inFlightRenewal) {
      return inFlightRenewal;
    }
    inFlightRenewal = renewMigrationLock({
      executeSql,
      lockOwnerId,
      lockTtlMs,
    })
      .catch((err) => {
        throw recordLockLoss(err);
      })
      .finally(() => {
        inFlightRenewal = null;
      });
    return inFlightRenewal;
  };

  const heartbeatTimer = setInterval(() => {
    if (stopped || inFlightRenewal || lockLostError) {
      return;
    }
    void runSerializedRenewal().catch(() => {
      // Captured in lockLostError and propagated via heartbeatAbortController / checks.
    });
  }, heartbeatIntervalMs);
  heartbeatTimer.unref?.();

  try {
    const entries = await fs.readdir(migrationsDir, { withFileTypes: true });
    const migrationFiles = entries
      .filter((e) => e.isFile() && e.name.endsWith('.sql'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));

    const existingRows = (await executeSql(
      'SELECT id, checksum FROM schema_migrations ORDER BY id ASC'
    )) as Array<{ id: string; checksum: string }> | undefined;

    const appliedMap = new Map<string, string>();
    if (Array.isArray(existingRows)) {
      for (const row of existingRows) {
        appliedMap.set(row.id, row.checksum);
      }
    }

    const applied: string[] = [];
    const skipped: string[] = [];
    let totalStatementsExecuted = 0;

    for (const fileName of migrationFiles) {
      if (lockLostError) {
        throw lockLostError;
      }

      const fullPath = path.join(migrationsDir, fileName);
      const ddl = await fs.readFile(fullPath, 'utf8');
      const checksum = computeMigrationChecksum(ddl);

      const existingChecksum = appliedMap.get(fileName);
      if (existingChecksum !== undefined) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Migration checksum mismatch for "${fileName}": previously applied=${existingChecksum}, current=${checksum}. Refusing to proceed.`
          );
        }
        skipped.push(fileName);
        continue;
      }

      // Verify & renew lease ownership immediately before applying each migration file.
      await runSerializedRenewal();

      const statements = splitSqlStatements(ddl);
      if (executeTransaction) {
        await raceWithAbort(
          executeTransaction(
            [
              ...statements.map((query) => ({ query })),
              {
                query: 'INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)',
                params: [fileName, checksum],
              },
            ],
            { signal: heartbeatAbortController.signal }
          ),
          heartbeatAbortController.signal,
          () => lockLostError ?? new MigrationLockLostError()
        );
        totalStatementsExecuted += statements.length;
      } else {
        for (const stmt of statements) {
          if (lockLostError) {
            throw lockLostError;
          }
          await raceWithAbort(
            executeSql(stmt),
            heartbeatAbortController.signal,
            () => lockLostError ?? new MigrationLockLostError()
          );
          totalStatementsExecuted += 1;
        }

        if (lockLostError) {
          throw lockLostError;
        }
        await raceWithAbort(
          executeSql(
            'INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)',
            [fileName, checksum]
          ),
          heartbeatAbortController.signal,
          () => lockLostError ?? new MigrationLockLostError()
        );
      }

      if (lockLostError) {
        throw lockLostError;
      }

      applied.push(fileName);
      logger?.info(`Applied migration ${fileName} (${statements.length} statements)`);
    }

    if (lockLostError) {
      throw lockLostError;
    }

    return { applied, skipped, totalStatementsExecuted };
  } finally {
    stopped = true;
    clearInterval(heartbeatTimer);
    if (inFlightRenewal) {
      await inFlightRenewal.catch(() => {
        // Already recorded in lockLostError
      });
    }
    if (!lockLostError) {
      await executeSql(
        "DELETE FROM schema_migration_lock WHERE id = 'global' AND owner_id = $1",
        [lockOwnerId]
      );
    }
  }
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
  getError: () => Error
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(getError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(getError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}
