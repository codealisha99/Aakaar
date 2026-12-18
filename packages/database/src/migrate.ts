import * as path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { ConfigurationError } from '@aakaar/shared';
import { runMigrations } from './migrator.js';
import { loadRootEnv } from './workspace-root.js';

async function main() {
  loadRootEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new ConfigurationError('DATABASE_URL must be set to run database migrations.');
  }
  const sql = neon(databaseUrl);
  const migrationsDir = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    'migrations'
  );

  const result = await runMigrations({
    executeSql: (query, params) => (params ? sql(query, params) : sql(query)),
    executeTransaction: async (statements, txOptions) => {
      await sql.transaction(
        (txn) =>
          statements.map((s) => (s.params ? txn(s.query, s.params) : txn(s.query))),
        txOptions?.signal ? { fetchOptions: { signal: txOptions.signal } } : undefined
      );
    },
    migrationsDir,
    logger: { info: (msg) => console.log(msg) },
  });

  console.log(
    `Migrations complete: applied=${result.applied.length} (${result.applied.join(', ') || 'none'}), skipped=${result.skipped.length}, statements=${result.totalStatementsExecuted}`
  );
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
