import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function cleanupRetainedSandbox(options: {
  generationId?: string;
  workspaceBaseDir?: string;
  dockerBinary?: string;
}): Promise<{ removedContainers: string[]; removedWorkspaces: string[] }> {
  const docker = options.dockerBinary ?? 'docker';
  const baseDir = path.resolve(
    options.workspaceBaseDir ?? path.join(process.cwd(), '.aakaar-sandboxes')
  );
  const removedContainers: string[] = [];
  const removedWorkspaces: string[] = [];

  try {
    const filterPrefix = options.generationId
      ? `aakaar-sbx-${options.generationId}`
      : 'aakaar-sbx-';
    const { stdout } = await execFileAsync(docker, [
      'ps',
      '-a',
      '--filter',
      `name=${filterPrefix}`,
      '--format',
      '{{.Names}}',
    ]);
    const names = stdout
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const name of names) {
      await execFileAsync(docker, ['rm', '-f', name]);
      removedContainers.push(name);
    }
  } catch {
    // Docker may not be running; still clean local retained workspaces if requested
  }

  if (options.generationId) {
    const target = path.join(baseDir, options.generationId);
    try {
      await fs.access(target);
      await fs.rm(target, { recursive: true, force: true });
      removedWorkspaces.push(target);
    } catch {
      // Workspace already absent
    }
  } else {
    try {
      const entries = await fs.readdir(baseDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const target = path.join(baseDir, entry.name);
          await fs.rm(target, { recursive: true, force: true });
          removedWorkspaces.push(target);
        }
      }
    } catch {
      // Base dir does not exist
    }
  }

  return { removedContainers, removedWorkspaces };
}

const isCli =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('cleanup.ts');

if (isCli) {
  const generationId = process.argv[2];
  cleanupRetainedSandbox({ generationId })
    .then((res) => {
      console.log('Sandbox cleanup complete:', JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error('Sandbox cleanup failed:', err);
      process.exit(1);
    });
}
