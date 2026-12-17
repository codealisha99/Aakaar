import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ObjectStorageAdapter, PathTraversalError, type PrefixCopyOverride } from '@aakaar/shared';
import { findWorkspaceRoot } from './workspace-root.js';

export function resolveSafeStorageKey(baseDir: string, key: string): string {
  if (!key || key.includes('\0') || path.isAbsolute(key)) {
    throw new PathTraversalError(key, { reason: 'Invalid storage key' });
  }
  const normalized = key.replace(/^\/+/, '');
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, normalized);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new PathTraversalError(key, { resolvedBase, resolvedTarget });
  }
  return resolvedTarget;
}

export function computeSha256(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

export class FilesystemObjectStorageAdapter implements ObjectStorageAdapter {
  public readonly rootDir: string;

  constructor(
    rootDir = process.env.AAKAAR_ARTIFACTS_DIR ??
      path.join(findWorkspaceRoot(), '.aakaar-artifacts')
  ) {
    this.rootDir = path.resolve(rootDir);
  }

  async putObject(key: string, body: string | Uint8Array): Promise<void> {
    const target = resolveSafeStorageKey(this.rootDir, key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, body);
  }

  async getObject(key: string): Promise<Uint8Array | null> {
    const target = resolveSafeStorageKey(this.rootDir, key);
    try {
      const buf = await fs.readFile(target);
      return new Uint8Array(buf);
    } catch (error) {
      const err = error as { code?: string };
      if (err.code === 'ENOENT') return null;
      throw error;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const target = resolveSafeStorageKey(this.rootDir, key);
    await fs.rm(target, { force: true });
  }

  async listObjects(prefix: string): Promise<string[]> {
    const cleanPrefix = prefix.replace(/^\/+/, '');
    const results: string[] = [];

    const walk = async (dir: string, relBase: string) => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch (error) {
        const err = error as { code?: string };
        if (err.code === 'ENOENT') return;
        throw error;
      }
      for (const entry of entries) {
        const rel = relBase ? path.posix.join(relBase, entry.name) : entry.name;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full, rel);
        } else if (entry.isFile()) {
          if (!cleanPrefix || rel.startsWith(cleanPrefix)) {
            results.push(rel);
          }
        }
      }
    };

    await walk(this.rootDir, '');
    return results.sort();
  }

  async copyPrefix(fromPrefix: string, toPrefix: string, overrides: PrefixCopyOverride[] = []): Promise<void> {
    for (const key of await this.listObjects(fromPrefix)) {
      const bytes = await this.getObject(key);
      if (bytes) await this.putObject(toPrefix + key.slice(fromPrefix.length), bytes);
    }
    for (const o of overrides) {
      await this.putObject(o.key, o.body);
    }
  }
}
