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

export interface LoadRootEnvResult {
  loaded: boolean;
  path?: string;
  keysLoaded: string[];
}

/**
 * Loads variables from the monorepo root `.env` file into `process.env` without
 * overwriting variables already set in the environment and without logging values.
 */
export function loadRootEnv(startDir = process.cwd()): LoadRootEnvResult {
  const root = findWorkspaceRoot(startDir);
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) {
    return { loaded: false, keysLoaded: [] };
  }

  const content = fs.readFileSync(envPath, 'utf8');
  const keysLoaded: string[] = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const normalized = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = normalized.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }

    const key = normalized.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    let value = normalized.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const hashIdx = value.indexOf(' #');
      if (hashIdx >= 0) {
        value = value.slice(0, hashIdx).trim();
      }
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
      keysLoaded.push(key);
    }
  }

  return { loaded: true, path: envPath, keysLoaded };
}
