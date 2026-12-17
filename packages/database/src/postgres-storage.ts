import { neon } from '@neondatabase/serverless';
import type { ObjectStorageAdapter } from '@aakaar/shared';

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
    const pattern = `${prefix.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const rows = (await this.sql`SELECT key FROM stored_objects WHERE key LIKE ${pattern} ORDER BY key`) as Array<{
      key: string;
    }>;
    return rows.map((r) => r.key);
  }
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
