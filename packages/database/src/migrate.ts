import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { ConfigurationError } from '@aakaar/shared';

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new ConfigurationError('DATABASE_URL must be set to run database migrations.');
  }
  const sql = neon(databaseUrl);
  const migrationPath = path.resolve(
    path.dirname(new URL(import.meta.url).pathname),
    'migrations/0001_initial.sql'
  );
  const ddl = await fs.readFile(migrationPath, 'utf8');
  const statements = ddl
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const stmt of statements) {
    await sql(stmt);
  }
  console.log(`Applied ${statements.length} migration statements successfully.`);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
