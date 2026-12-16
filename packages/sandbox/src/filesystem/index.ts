import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { PathTraversalError, SandboxError } from '@aakaar/shared';

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  sizeBytes?: number;
}

/**
 * Resolves a relative path inside a sandbox workspace root.
 * Strictly blocks absolute paths, null bytes, and path traversal (`..`).
 */
export function resolveSandboxPath(workspaceRoot: string, targetPath: string): string {
  if (!targetPath || targetPath.includes('\0')) {
    throw new PathTraversalError(targetPath, { reason: 'Empty path or null byte' });
  }
  if (path.isAbsolute(targetPath)) {
    throw new PathTraversalError(targetPath, { reason: 'Absolute paths are not permitted' });
  }

  const resolvedRoot = path.resolve(workspaceRoot);
  const resolvedTarget = path.resolve(resolvedRoot, targetPath);

  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new PathTraversalError(targetPath, {
      resolvedRoot,
      resolvedTarget,
    });
  }

  return resolvedTarget;
}

export class SandboxFilesystem {
  constructor(private readonly workspaceRoot: string) {}

  get root(): string {
    return path.resolve(this.workspaceRoot);
  }

  resolve(relativePath: string): string {
    return resolveSandboxPath(this.workspaceRoot, relativePath);
  }

  async ensureWorkspaceRoot(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
  }

  async createDirectory(relativePath: string): Promise<string> {
    const target = this.resolve(relativePath);
    await fs.mkdir(target, { recursive: true });
    return relativePath;
  }

  async writeFile(relativePath: string, content: string): Promise<{ path: string; sizeBytes: number }> {
    const target = this.resolve(relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    const sizeBytes = Buffer.byteLength(content, 'utf8');
    return { path: relativePath, sizeBytes };
  }

  async readFile(relativePath: string): Promise<string> {
    const target = this.resolve(relativePath);
    try {
      return await fs.readFile(target, 'utf8');
    } catch (error) {
      throw new SandboxError(`Failed to read file: ${relativePath}`, { relativePath }, error);
    }
  }

  async editFile(
    relativePath: string,
    searchText: string,
    replaceText: string
  ): Promise<{ path: string; replaced: boolean }> {
    const content = await this.readFile(relativePath);
    if (!content.includes(searchText)) {
      return { path: relativePath, replaced: false };
    }
    const updated = content.replace(searchText, replaceText);
    await this.writeFile(relativePath, updated);
    return { path: relativePath, replaced: true };
  }

  async deleteFile(relativePath: string): Promise<void> {
    if (relativePath === '.' || relativePath === '' || relativePath === '/') {
      throw new PathTraversalError(relativePath, { reason: 'Cannot delete workspace root' });
    }
    const target = this.resolve(relativePath);
    await fs.rm(target, { force: true });
  }

  async exists(relativePath: string): Promise<boolean> {
    const target = this.resolve(relativePath);
    try {
      await fs.access(target);
      return true;
    } catch {
      return false;
    }
  }

  async listFiles(relativeDir = '.'): Promise<FileEntry[]> {
    const target = relativeDir === '.' ? this.root : this.resolve(relativeDir);
    const entries = await fs.readdir(target, { withFileTypes: true });
    const results: FileEntry[] = [];

    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      const rel = relativeDir === '.' ? entry.name : path.posix.join(relativeDir, entry.name);
      if (entry.isDirectory()) {
        results.push({ name: entry.name, path: rel, type: 'directory' });
      } else if (entry.isFile()) {
        const stat = await fs.stat(path.join(target, entry.name));
        results.push({
          name: entry.name,
          path: rel,
          type: 'file',
          sizeBytes: stat.size,
        });
      }
    }
    return results;
  }

  async inspectTree(relativeDir = '.', maxDepth = 4): Promise<string[]> {
    const collected: string[] = [];
    const walk = async (dir: string, depth: number) => {
      if (depth > maxDepth) return;
      const entries = await this.listFiles(dir);
      for (const entry of entries) {
        collected.push(entry.type === 'directory' ? `${entry.path}/` : entry.path);
        if (entry.type === 'directory') {
          await walk(entry.path, depth + 1);
        }
      }
    };
    await walk(relativeDir, 0);
    return collected;
  }
}
