import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ExecutionContext } from '@cloudflare/workers-types';
import { afterEach, describe, expect, it } from 'vitest';
import {
  InMemoryAakaarRepository,
  runMigrations,
  splitSqlStatements,
} from '../../packages/database/src/index.js';
import workerDefault, {
  createWorkerApp,
  validateWorkerEnv,
} from '../../apps/api/src/index.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aakaar-mig-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Phase 1 & 2: Migrations & Cloudflare Worker Foundation', () => {
  it('1. applies all migrations 0001..0004 in strict order and skips already-applied migrations idempotently', async () => {
    const migrationsDir = path.resolve(
      process.cwd(),
      'packages/database/src/migrations'
    );
    const appliedRows = new Map<string, string>();
    const executedStatements: string[] = [];

    const executeSql = async (query: string, params?: unknown[]) => {
      if (
        query.includes('INSERT INTO schema_migration_lock') ||
        query.includes('UPDATE schema_migration_lock')
      ) {
        return [{ owner_id: String(params?.[0]) }];
      }
      if (query.startsWith('SELECT id, checksum FROM schema_migrations')) {
        return Array.from(appliedRows.entries()).map(([id, checksum]) => ({ id, checksum }));
      }
      if (query.startsWith('INSERT INTO schema_migrations')) {
        const [id, checksum] = params as [string, string];
        appliedRows.set(id, checksum);
        return [];
      }
      executedStatements.push(query);
      return [];
    };

    const first = await runMigrations({ executeSql, migrationsDir });
    expect(first.applied).toEqual([
      '0001_initial.sql',
      '0002_observability_and_artifacts.sql',
      '0003_generation_status_and_model_accounting.sql',
      '0004_governance_and_ownership_foundation.sql',
      '0005_stored_objects.sql',
      '0006_versions_and_revisions.sql',
      '0007_users_and_sessions.sql',
      '0008_project_claim_tokens.sql',
    ]);
    expect(first.skipped).toEqual([]);
    expect(first.totalStatementsExecuted).toBeGreaterThan(10);

    expect(first.totalStatementsExecuted).toBeGreaterThan(10);
    const second = await runMigrations({ executeSql, migrationsDir });
    expect(second.applied).toEqual([]);
    expect(second.skipped).toEqual(first.applied);
    expect(second.totalStatementsExecuted).toBe(0);
  });

  it('2. detects checksum mismatch and handles failed migrations safely without recording them', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, '0001_a.sql'), 'CREATE TABLE t1 (id TEXT);', 'utf8');
    await fs.writeFile(path.join(dir, '0002_b.sql'), 'CREATE TABLE t2 (id TEXT);', 'utf8');

    const appliedRows = new Map<string, string>();
    let failSecond = true;

    const executeSql = async (query: string, params?: unknown[]) => {
      if (
        query.includes('INSERT INTO schema_migration_lock') ||
        query.includes('UPDATE schema_migration_lock')
      ) {
        return [{ owner_id: String(params?.[0]) }];
      }
      if (query.startsWith('SELECT id, checksum FROM schema_migrations')) {
        return Array.from(appliedRows.entries()).map(([id, checksum]) => ({ id, checksum }));
      }
      if (query.startsWith('INSERT INTO schema_migrations')) {
        const [id, checksum] = params as [string, string];
        appliedRows.set(id, checksum);
        return [];
      }
      if (failSecond && query.includes('t2')) {
        throw new Error('Simulated DDL failure');
      }
      return [];
    };

    await expect(runMigrations({ executeSql, migrationsDir: dir })).rejects.toThrow(
      'Simulated DDL failure'
    );
    expect(appliedRows.has('0001_a.sql')).toBe(true);
    expect(appliedRows.has('0002_b.sql')).toBe(false);

    // Retry after fixing transient error applies only 0002_b.sql
    failSecond = false;
    const retry = await runMigrations({ executeSql, migrationsDir: dir });
    expect(retry.applied).toEqual(['0002_b.sql']);
    expect(retry.skipped).toEqual(['0001_a.sql']);

    // Checksum mismatch on altered 0001_a.sql refuses to proceed
    await fs.writeFile(path.join(dir, '0001_a.sql'), 'CREATE TABLE t1_modified (id TEXT);', 'utf8');
    await expect(runMigrations({ executeSql, migrationsDir: dir })).rejects.toThrow(
      'Migration checksum mismatch'
    );
  });

  it('3. splits SQL statements cleanly without comments', () => {
    const stmts = splitSqlStatements('-- comment\nCREATE TABLE a (x INT);\n-- another\nALTER TABLE a ADD COLUMN y TEXT;');
    expect(stmts).toEqual([
      'CREATE TABLE a (x INT)',
      'ALTER TABLE a ADD COLUMN y TEXT',
    ]);
  });

  it('4. validates WorkerEnv and returns explicit 503 for unconfigured DB and unavailable workflow', async () => {
    const missingStatus = validateWorkerEnv({ AAKAAR_ENV: 'production' });
    expect(missingStatus.valid).toBe(false);
    expect(missingStatus.missingRequired).toContain('DATABASE_URL');

    // Unconfigured Worker: /health returns degraded, /ready returns 503, /generations returns 503
    const unconfiguredReq = new Request('https://api.aakaar.test/health');
    const healthRes = await workerDefault.fetch(
      unconfiguredReq,
      { AAKAAR_ENV: 'production' },
      {} as ExecutionContext
    );
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string; runtime: string };
    expect(healthJson.status).toBe('degraded');
    expect(healthJson.runtime).toBe('cloudflare-worker');

    const readyRes = await workerDefault.fetch(
      new Request('https://api.aakaar.test/ready'),
      { AAKAAR_ENV: 'production' },
      {} as ExecutionContext
    );
    expect(readyRes.status).toBe(503);

    const dbMissingRes = await workerDefault.fetch(
      new Request('https://api.aakaar.test/generations'),
      { AAKAAR_ENV: 'production' },
      {} as ExecutionContext
    );
    expect(dbMissingRes.status).toBe(503);

    // Configured repo, no remote workflow runner: POST /generations returns explicit 503 WORKFLOW_UNAVAILABLE
    const app = createWorkerApp(
      { AAKAAR_ENV: 'test', AAKAAR_ALLOW_IN_MEMORY: 'true' },
      { repository: new InMemoryAakaarRepository() }
    );
    const listRes = await app.request('/generations');
    expect(listRes.status).toBe(200);

    const createRes = await app.request('/generations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectName: 'Test' }),
    });
    expect(createRes.status).toBe(503);
    const createJson = (await createRes.json()) as { error: string };
    expect(createJson.error).toBe('WORKFLOW_UNAVAILABLE');
  });
});
