import { neon } from '@neondatabase/serverless';
import type { ObjectStorageAdapter, PrefixCopyOverride } from '@aakaar/shared';

/**
 * ObjectStorageAdapter on Neon Postgres (table `stored_objects`, migration 0005).
 * Works in Node and Cloudflare Workers (HTTP driver).
 * ponytail: base64 TEXT rows are fine for small generated sites; move to R2/Neon object storage if artifacts grow past a few MB.
 */
export class PostgresObjectStorageAdapter implements ObjectStorageAdapter {
  private readonly sql: ReturnType<typeof neon>;

  constructor(databaseUrl: string) {
    this.sql = neon(databaseUrl);
  }

  async putObject(key: string, body: string | Uint8Array, contentType?: string): Promise<void> {
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    await this.sql`
      INSERT INTO stored_objects (key, content_type, data_base64, updated_at)
      VALUES (${key}, ${contentType ?? null}, ${toBase64(bytes)}, NOW())
      ON CONFLICT (key) DO UPDATE
        SET content_type = EXCLUDED.content_type, data_base64 = EXCLUDED.data_base64, updated_at = NOW()`;
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    const rows = (await this.sql`SELECT data_base64 FROM stored_objects WHERE key = ${key}`) as Array<{
      data_base64: string;
    }>;
    return rows[0] ? fromBase64(rows[0].data_base64) : null;
  }

  async deleteObject(key: string): Promise<void> {
    await this.sql`DELETE FROM stored_objects WHERE key = ${key}`;
  }

  async listObjects(prefix: string): Promise<string[]> {
    const pattern = likePrefixPattern(prefix);
    const rows = (await this.sql`SELECT key FROM stored_objects WHERE key LIKE ${pattern} ORDER BY key`) as Array<{
      key: string;
    }>;
    return rows.map((r) => r.key);
  }

  /**
   * Server-side copy: one HTTP request (one Worker subrequest) regardless of object count.
   * The copy and the overrides run in a single Neon transaction, so a failure leaves no partial copy.
   */
  async copyPrefix(fromPrefix: string, toPrefix: string, overrides: PrefixCopyOverride[] = []): Promise<void> {
    const copy = this.sql`
      INSERT INTO stored_objects (key, content_type, data_base64, updated_at)
      SELECT ${toPrefix} || substr(key, ${fromPrefix.length + 1}), content_type, data_base64, NOW()
      FROM stored_objects
      WHERE key LIKE ${likePrefixPattern(fromPrefix)}
      ON CONFLICT (key) DO UPDATE
        SET content_type = EXCLUDED.content_type, data_base64 = EXCLUDED.data_base64, updated_at = NOW()`;
    // Overrides come after the copy so they win when a destination key is written by both.
    const writes = overrides.map(
      (o) => this.sql`
        INSERT INTO stored_objects (key, content_type, data_base64, updated_at)
        VALUES (${o.key}, ${o.contentType ?? null}, ${toBase64(new TextEncoder().encode(o.body))}, NOW())
        ON CONFLICT (key) DO UPDATE
          SET content_type = EXCLUDED.content_type, data_base64 = EXCLUDED.data_base64, updated_at = NOW()`
    );
    await this.sql.transaction([copy, ...writes]);
  }
}

/** LIKE pattern matching keys that start with `prefix` (LIKE metacharacters escaped). */
function likePrefixPattern(prefix: string): string {
  return `${prefix.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
