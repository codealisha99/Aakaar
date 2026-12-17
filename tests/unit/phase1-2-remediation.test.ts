import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GenerationSchema,
  ProjectSchema,
  ValidationError,
} from '@aakaar/shared';
import {
  InMemoryAakaarRepository,
  runMigrations,
  splitSqlStatements,
} from '../../packages/database/src/index.js';
import { createWorkerApp } from '../../apps/api/src/index.js';

const sampleBusinessSpec = {
  businessName: 'Remediation Bakery',
  industry: 'Bakery',
  description: 'Artisan loaves',
  targetAudience: 'Locals',
  brandTone: 'Warm',
  productsOrServices: [{ name: 'Loaf', description: 'Sourdough' }],
};

describe('Phase 1 & 2 Remediation Verification', () => {
  describe('1. Ownership contract', () => {
    it('accepts userId, null, and omitted userId in ProjectSchema and GenerationSchema', () => {
      const now = new Date().toISOString();
      const legacyProj = ProjectSchema.parse({
        id: 'proj_legacy',
        name: 'Legacy',
        businessSpec: sampleBusinessSpec,
        createdAt: now,
        updatedAt: now,
      });
      expect(legacyProj.userId).toBeUndefined();

      const nullProj = ProjectSchema.parse({
        id: 'proj_null',
        userId: null,
        name: 'Legacy Null',
        businessSpec: sampleBusinessSpec,
        createdAt: now,
        updatedAt: now,
      });
      expect(nullProj.userId).toBeNull();

      const ownedGen = GenerationSchema.parse({
        id: 'gen_owned',
        projectId: 'proj_owned',
        userId: 'user_123',
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      });
      expect(ownedGen.userId).toBe('user_123');
    });

    it('persists userId, inherits project ownership on generation creation, and rejects mismatched userId', async () => {
      const repo = new InMemoryAakaarRepository();

      const ownedProject = await repo.createProject({
        userId: 'user_alice',
        name: 'Alice Bakery',
        businessSpec: sampleBusinessSpec,
      });
      expect(ownedProject.userId).toBe('user_alice');
      expect((await repo.getProject(ownedProject.id))?.userId).toBe('user_alice');

      const inheritedGen = await repo.createGeneration({
        projectId: ownedProject.id,
        goal: 'Build site',
      });
      expect(inheritedGen.userId).toBe('user_alice');

      await expect(
        repo.createGeneration({
          projectId: ownedProject.id,
          userId: 'user_bob',
        })
      ).rejects.toThrow(ValidationError);

      // Legacy project with no userId remains valid and unowned
      const legacyProject = await repo.createProject({
        name: 'Legacy Bakery',
        businessSpec: sampleBusinessSpec,
      });
      expect(legacyProject.userId).toBeUndefined();
      const legacyGen = await repo.createGeneration({ projectId: legacyProject.id });
      expect(legacyGen.userId).toBeUndefined();
    });
  });

  describe('2. Migration parser, concurrency lease, and partial-failure recovery', () => {
    it('handles line comments, inline comments, block comments, and quoted semicolons', () => {
      const sql = `
        -- Leading comment
        CREATE TABLE IF NOT EXISTS demo (
          id TEXT PRIMARY KEY, -- inline comment; ignored
          note TEXT DEFAULT 'hello; world; ''quoted''' /* block; comment */
        );
        /* Multi-line
           block comment */
        CREATE INDEX IF NOT EXISTS "idx;demo" ON demo(id);
      `;
      const stmts = splitSqlStatements(sql);
      expect(stmts).toHaveLength(2);
      expect(stmts[0]).toContain("'hello; world; ''quoted'''");
      expect(stmts[1]).toBe('CREATE INDEX IF NOT EXISTS "idx;demo" ON demo(id)');
    });

    it('explicitly rejects unsupported SQL constructs (dollar-quoting, transaction control, COPY stdin)', () => {
      expect(() =>
        splitSqlStatements("DO $$ BEGIN RAISE NOTICE 'hi'; END $$;")
      ).toThrow(/dollar-quoted block/i);

      expect(() =>
        splitSqlStatements('CREATE FUNCTION f() RETURNS void AS $fn$ SELECT 1; $fn$ LANGUAGE sql;')
      ).toThrow(/dollar-quoted block/i);

      expect(() => splitSqlStatements('BEGIN; CREATE TABLE t(id INT); COMMIT;')).toThrow(
        /explicit transaction statement/i
      );

      expect(() => splitSqlStatements('COPY t FROM stdin;')).toThrow(/COPY \.\.\. FROM stdin/i);
      expect(() => splitSqlStatements("SELECT 'unterminated;")).toThrow(/unterminated/i);
    });

    it('prevents concurrent migration runs via schema_migration_lock and releases lock on completion', async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-mig-lock-'));
      try {
        await fs.writeFile(
          path.join(dir, '0001_init.sql'),
          'CREATE TABLE IF NOT EXISTS t1 (id TEXT PRIMARY KEY);'
        );

        let currentLockOwner: string | null = null;
        const applied = new Map<string, string>();

        const makeExecutor = () => async (query: string, params?: unknown[]) => {
          if (query.includes('INSERT INTO schema_migration_lock')) {
            const owner = String(params?.[0]);
            if (currentLockOwner === null) {
              currentLockOwner = owner;
              return [{ owner_id: owner }];
            }
            return [];
          }
          if (query.includes('UPDATE schema_migration_lock')) {
            const owner = String(params?.[0]);
            return currentLockOwner === owner ? [{ owner_id: owner }] : [];
          }
          if (query.includes('DELETE FROM schema_migration_lock')) {
            const owner = String(params?.[0]);
            if (currentLockOwner === owner) {
              currentLockOwner = null;
            }
            return [];
          }
          if (query.includes('SELECT id, checksum FROM schema_migrations')) {
            return Array.from(applied.entries()).map(([id, checksum]) => ({ id, checksum }));
          }
          if (query.includes('INSERT INTO schema_migrations')) {
            applied.set(String(params?.[0]), String(params?.[1]));
          }
          return [];
        };

        // Simulate lock already held by another process
        currentLockOwner = 'other-runner';
        await expect(
          runMigrations({
            executeSql: makeExecutor(),
            migrationsDir: dir,
            lockOwnerId: 'runner-2',
          })
        ).rejects.toThrow(/Migration lock is currently held/i);

        // Release and run normally; lock must be released afterward
        currentLockOwner = null;
        const res = await runMigrations({
          executeSql: makeExecutor(),
          migrationsDir: dir,
          lockOwnerId: 'runner-1',
        });
        expect(res.applied).toEqual(['0001_init.sql']);
        expect(currentLockOwner).toBeNull();
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });

    it('recovers cleanly on retry after partial failure and supports atomic executeTransaction', async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-mig-retry-'));
      try {
        await fs.writeFile(
          path.join(dir, '0001_multi.sql'),
          [
            'CREATE TABLE IF NOT EXISTS a (id TEXT PRIMARY KEY);',
            'CREATE TABLE IF NOT EXISTS b (id TEXT PRIMARY KEY);',
          ].join('\n')
        );

        const applied = new Map<string, string>();
        let lockOwner: string | null = null;
        let failSecondStatement = true;
        const executedQueries: string[] = [];

        const executeSql = async (query: string, params?: unknown[]) => {
          if (query.includes('INSERT INTO schema_migration_lock')) {
            const owner = String(params?.[0]);
            if (!lockOwner) {
              lockOwner = owner;
              return [{ owner_id: owner }];
            }
            return [];
          }
          if (query.includes('UPDATE schema_migration_lock')) {
            const owner = String(params?.[0]);
            return lockOwner === owner ? [{ owner_id: owner }] : [];
          }
          if (query.includes('DELETE FROM schema_migration_lock')) {
            if (lockOwner === String(params?.[0])) lockOwner = null;
            return [];
          }
          if (query.includes('SELECT id, checksum FROM schema_migrations')) {
            return Array.from(applied.entries()).map(([id, checksum]) => ({ id, checksum }));
          }
          if (query.includes('INSERT INTO schema_migrations')) {
            applied.set(String(params?.[0]), String(params?.[1]));
            return [];
          }
          if (query.includes('CREATE TABLE IF NOT EXISTS b') && failSecondStatement) {
            throw new Error('Simulated transient failure on statement 2');
          }
          executedQueries.push(query);
          return [];
        };

        await expect(
          runMigrations({ executeSql, migrationsDir: dir, lockOwnerId: 'r1' })
        ).rejects.toThrow('Simulated transient failure on statement 2');

        // Ledger must NOT record the failed migration, and lock must be released
        expect(applied.size).toBe(0);
        expect(lockOwner).toBeNull();

        // Retry with executeTransaction succeeds atomically
        failSecondStatement = false;
        const txBatches: number[] = [];
        const retryRes = await runMigrations({
          executeSql,
          executeTransaction: async (stmts) => {
            txBatches.push(stmts.length);
            for (const s of stmts) {
              await executeSql(s.query, s.params);
            }
          },
          migrationsDir: dir,
          lockOwnerId: 'r2',
        });

        expect(retryRes.applied).toEqual(['0001_multi.sql']);
        expect(txBatches).toEqual([3]); // 2 DDL statements + 1 schema_migrations insert
        expect(applied.has('0001_multi.sql')).toBe(true);
      } finally {
        await fs.rm(dir, { recursive: true, force: true });
      }
    });
  });

  describe('3. Worker execution-runner guard, /health, and /ready', () => {
    it('fails with 503 WORKFLOW_UNAVAILABLE before creating any DB records even when EXECUTION_RUNNER_URL is set', async () => {
      const repo = new InMemoryAakaarRepository();
      const app = createWorkerApp(
        {
          AAKAAR_ENV: 'staging',
          AAKAAR_ALLOW_IN_MEMORY: 'true',
          EXECUTION_RUNNER_URL: 'https://runner.example.com',
        },
        { repository: repo }
      );

      const healthRes = await app.request('/health');
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as Record<string, unknown>;
      expect(healthJson.workflowRunnerConfigured).toBe(false);

      const postRes = await app.request('/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: 'Should Not Persist',
          businessSpec: sampleBusinessSpec,
        }),
      });
      expect(postRes.status).toBe(503);
      const postJson = (await postRes.json()) as Record<string, unknown>;
      expect(postJson.error).toBe('WORKFLOW_UNAVAILABLE');

      // Zero orphaned generations
      expect(await repo.listGenerations()).toHaveLength(0);
    });

    it('returns degraded /health and 503 /ready when DATABASE_URL is missing, and 200 /ready in in-memory mode', async () => {
      const unconfigured = createWorkerApp({ AAKAAR_ENV: 'development' });
      const h1 = await unconfigured.request('/health');
      expect(h1.status).toBe(200);
      expect((await h1.json()) as Record<string, unknown>).toMatchObject({
        status: 'degraded',
        databaseConfigured: false,
      });

      const r1 = await unconfigured.request('/ready');
      expect(r1.status).toBe(503);

      const inMem = createWorkerApp({
        AAKAAR_ENV: 'development',
        AAKAAR_ALLOW_IN_MEMORY: 'true',
      });
      const h2 = await inMem.request('/health');
      expect(h2.status).toBe(200);
      expect((await h2.json()) as Record<string, unknown>).toMatchObject({
        status: 'ok',
      });

      const r2 = await inMem.request('/ready');
      expect(r2.status).toBe(200);
    });
  });
});
