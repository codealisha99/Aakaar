import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Walks upward from `startDir` to locate the monorepo root (containing `pnpm-workspace.yaml`).
 * Falls back to `startDir` if not found (e.g. standalone temp directories in tests).
 */
export function findWorkspaceRoot(startDir = process.cwd()): string {
  let current = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(startDir);
    }
    current = parent;
  }
}
