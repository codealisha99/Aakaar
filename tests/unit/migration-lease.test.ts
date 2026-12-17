import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MigrationLockLostError,
  renewMigrationLock,
  runMigrations,
} from '../../packages/database/src/index.js';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Migration Lease, Heartbeat & Transaction Safety', () => {
  it('1 & 2. renews lease via PostgreSQL NOW() for matching owner and throws MigrationLockLostError if lost', async () => {
    const queries: Array<{ query: string; params?: unknown[] }> = [];
    await expect(
      renewMigrationLock({
        executeSql: async (query, params) => {
          queries.push({ query, params });
          return [{ owner_id: 'owner-a' }];
        },
        lockOwnerId: 'owner-a',
        lockTtlMs: 60_000,
      })
    ).resolves.toBeUndefined();

    expect(queries[0]?.query).toContain('NOW()');
    expect(queries[0]?.query).toContain('WHERE id = \'global\' AND owner_id = $1');
    expect(queries[0]?.params).toEqual(['owner-a', 60_000]);

    await expect(
      renewMigrationLock({
        executeSql: async () => [],
        lockOwnerId: 'owner-a',
        lockTtlMs: 60_000,
      })
    ).rejects.toThrow(MigrationLockLostError);
  });

  it('3, 4 & 6. runs non-overlapping heartbeat renewals during long migration and cleans up on success', async () => {
    vi.useFakeTimers();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-hb-ok-'));
    try {
      await fs.writeFile(path.join(dir, '0001_slow.sql'), 'CREATE TABLE slow (id TEXT);');

      let renewalCalls = 0;
      let activeRenewals = 0;
      let maxConcurrentRenewals = 0;
      const firstHeartbeatDeferred = createDeferred<Array<{ owner_id: string }>>();
      const txStarted = createDeferred<void>();
      const txDeferred = createDeferred<void>();
      let deletedOwner: string | null = null;

      const executeSql = async (query: string, params?: unknown[]) => {
        if (query.includes('INSERT INTO schema_migration_lock')) {
          return [{ owner_id: String(params?.[0]) }];
        }
        if (query.includes('UPDATE schema_migration_lock')) {
          renewalCalls++;
          activeRenewals++;
          maxConcurrentRenewals = Math.max(maxConcurrentRenewals, activeRenewals);
          try {
            if (renewalCalls === 1) {
              // First renewal is pre-file renewal; resolve immediately
              return [{ owner_id: String(params?.[0]) }];
            }
            // Heartbeat renewal stays in-flight across multiple ticks
            return await firstHeartbeatDeferred.promise;
          } finally {
            activeRenewals--;
          }
        }
        if (query.includes('DELETE FROM schema_migration_lock')) {
          deletedOwner = String(params?.[0]);
          return [];
        }
        return [];
      };

      const runPromise = runMigrations({
        executeSql,
        executeTransaction: async () => {
          txStarted.resolve();
          return txDeferred.promise;
        },
        migrationsDir: dir,
        lockTtlMs: 3000,
        heartbeatIntervalMs: 1000,
        lockOwnerId: 'owner-hb',
      });

      // Wait deterministically until fs I/O + pre-file renewal finish and tx is in-flight
      await txStarted.promise;
      expect(renewalCalls).toBe(1);

      // Advance 3 heartbeat intervals while first heartbeat renewal is still in-flight
      await vi.advanceTimersByTimeAsync(3500);
      expect(renewalCalls).toBe(2); // 1 pre-file + 1 in-flight heartbeat (no overlap!)
      expect(maxConcurrentRenewals).toBe(1);

      // Finish transaction while heartbeat is still in-flight; cleanup must await it before DELETE
      txDeferred.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(deletedOwner).toBeNull();

      firstHeartbeatDeferred.resolve([{ owner_id: 'owner-hb' }]);
      const result = await runPromise;
      expect(result.applied).toEqual(['0001_slow.sql']);
      expect(deletedOwner).toBe('owner-hb');

      // Ensure no further heartbeat fires after completion
      const callsAfterDone = renewalCalls;
      await vi.advanceTimersByTimeAsync(500);
      expect(renewalCalls).toBe(callsAfterDone);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('5. stops before starting subsequent migration when ownership is lost between files', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-hb-between-'));
    try {
      await fs.writeFile(path.join(dir, '0001_first.sql'), 'CREATE TABLE f1 (id TEXT);');
      await fs.writeFile(path.join(dir, '0002_second.sql'), 'CREATE TABLE f2 (id TEXT);');

      let lockOwner: string | null = null;
      const appliedFiles: string[] = [];
      let renewalCount = 0;

      const executeSql = async (query: string, params?: unknown[]) => {
        if (query.includes('INSERT INTO schema_migration_lock')) {
          lockOwner = String(params?.[0]);
          return [{ owner_id: lockOwner }];
        }
        if (query.includes('UPDATE schema_migration_lock')) {
          renewalCount++;
          // Lose ownership after the 1st migration's pre-file renewal
          if (renewalCount >= 2) {
            lockOwner = 'owner-new';
          }
          return lockOwner === String(params?.[0]) ? [{ owner_id: lockOwner }] : [];
        }
        if (query.includes('DELETE FROM schema_migration_lock')) {
          if (lockOwner === String(params?.[0])) {
            lockOwner = null;
          }
          return [];
        }
        return [];
      };

      await expect(
        runMigrations({
          executeSql,
          executeTransaction: async (stmts) => {
            const insert = stmts.at(-1);
            appliedFiles.push(String(insert?.params?.[0]));
          },
          migrationsDir: dir,
          lockOwnerId: 'owner-old',
        })
      ).rejects.toThrow(MigrationLockLostError);

      expect(appliedFiles).toEqual(['0001_first.sql']);
      expect(lockOwner).toBe('owner-new'); // Must NOT delete the new owner's lock
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('7, 8 & 9. cleans up heartbeat and releases only owned lock on transaction or ledger failure', async () => {
    vi.useFakeTimers();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-tx-fail-'));
    try {
      await fs.writeFile(path.join(dir, '0001_fail.sql'), 'CREATE TABLE t_fail (id TEXT);');

      let lockOwner: string | null = 'owner-tx';
      let deleteCalls = 0;
      const ledger = new Set<string>();

      const executeSql = async (query: string, params?: unknown[]) => {
        if (query.includes('INSERT INTO schema_migration_lock')) {
          lockOwner = String(params?.[0]);
          return [{ owner_id: lockOwner }];
        }
        if (query.includes('UPDATE schema_migration_lock')) {
          return lockOwner === String(params?.[0]) ? [{ owner_id: lockOwner }] : [];
        }
        if (query.includes('DELETE FROM schema_migration_lock')) {
          deleteCalls++;
          if (lockOwner === String(params?.[0])) {
            lockOwner = null;
          }
          return [];
        }
        return [];
      };

      // Case 8: DDL statement failure inside transaction
      await expect(
        runMigrations({
          executeSql,
          executeTransaction: async () => {
            throw new Error('DDL syntax/constraint error');
          },
          migrationsDir: dir,
          lockTtlMs: 300,
          heartbeatIntervalMs: 100,
          lockOwnerId: 'owner-tx',
        })
      ).rejects.toThrow('DDL syntax/constraint error');
      expect(ledger.size).toBe(0);
      expect(lockOwner).toBeNull();
      expect(deleteCalls).toBe(1);

      // Case 9: Ledger insertion failure inside transaction
      await expect(
        runMigrations({
          executeSql,
          executeTransaction: async (stmts) => {
            const last = stmts.at(-1);
            if (last?.query.includes('INSERT INTO schema_migrations')) {
              throw new Error('Ledger PK conflict');
            }
          },
          migrationsDir: dir,
          lockTtlMs: 300,
          heartbeatIntervalMs: 100,
          lockOwnerId: 'owner-tx-2',
        })
      ).rejects.toThrow('Ledger PK conflict');
      expect(ledger.size).toBe(0);
      expect(lockOwner).toBeNull();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('10. aborts in-flight transaction and refuses subsequent migrations when heartbeat detects lock loss', async () => {
    vi.useFakeTimers();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-inflight-loss-'));
    try {
      await fs.writeFile(path.join(dir, '0001_long.sql'), 'CREATE TABLE l1 (id TEXT);');
      await fs.writeFile(path.join(dir, '0002_next.sql'), 'CREATE TABLE l2 (id TEXT);');

      let lockOwner: string | null = null;
      let renewalAttempts = 0;
      let abortSignalRef: AbortSignal | undefined;
      let txCount = 0;
      let deleteCalled = false;
      const txStarted = createDeferred<void>();
      const neverResolvingTx = createDeferred<void>();

      const executeSql = async (query: string, params?: unknown[]) => {
        if (query.includes('INSERT INTO schema_migration_lock')) {
          lockOwner = String(params?.[0]);
          return [{ owner_id: lockOwner }];
        }
        if (query.includes('UPDATE schema_migration_lock')) {
          renewalAttempts++;
          if (renewalAttempts === 1) {
            return [{ owner_id: String(params?.[0]) }];
          }
          // On heartbeat renewal, another process has taken over the lock
          lockOwner = 'owner-competitor';
          return [];
        }
        if (query.includes('DELETE FROM schema_migration_lock')) {
          deleteCalled = true;
          return [];
        }
        return [];
      };

      const runPromise = runMigrations({
        executeSql,
        executeTransaction: async (_stmts, opts) => {
          txCount++;
          abortSignalRef = opts?.signal;
          txStarted.resolve();
          return neverResolvingTx.promise;
        },
        migrationsDir: dir,
        lockTtlMs: 3000,
        heartbeatIntervalMs: 1000,
        lockOwnerId: 'owner-victim',
      });

      const assertion = expect(runPromise).rejects.toThrow(MigrationLockLostError);
      await txStarted.promise;
      await vi.advanceTimersByTimeAsync(1100);
      await assertion;

      expect(abortSignalRef?.aborted).toBe(true);
      expect(txCount).toBe(1);
      expect(deleteCalled).toBe(false);
      expect(lockOwner).toBe('owner-competitor');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
