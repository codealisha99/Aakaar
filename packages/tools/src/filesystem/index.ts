import { z } from 'zod';
import { SandboxError } from '@aakaar/shared';
import { ToolExecutionContext, ToolRegistry } from '../registry/index.js';

function requireSandbox(ctx: ToolExecutionContext) {
  if (!ctx.sandboxManager) {
    throw new SandboxError('SandboxManager is not configured in ToolExecutionContext.');
  }
  return ctx.sandboxManager.get(ctx.generationId);
}

const KIT_FILE_NOTE =
  'Design-kit file seeded for this site and already described in your prompt (DESIGN KIT block). Link it from your HTML; do not read, copy or rewrite it. Write index.html now.';

/** kit/* and assets/art/* are seeded by the workflow; the builder only links them. */
export function isSeededKitFile(filePath: string): boolean {
  const normalized = filePath.replace(/^\.?\/+/, '');
  return normalized.startsWith('kit/') || normalized.startsWith('assets/art/');
}

export function registerFilesystemTools(registry: ToolRegistry): void {
  registry.register({
    name: 'list_files',
    description: 'List files and directories inside the generation sandbox workspace.',
    inputSchema: z.object({
      directory: z.string().default('.'),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      const entries = await sandbox.filesystem.listFiles(input.directory);
      return { directory: input.directory, entries };
    },
  });

  registry.register({
    name: 'read_file',
    description: 'Read a file inside the generation sandbox workspace.',
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      // Design-kit files are seeded before the build and described in the builder's prompt.
      // Reading them (sections.css alone is tens of KB) burned the builder's whole step
      // budget before it wrote index.html, so answer with a pointer instead.
      if (isSeededKitFile(input.path)) {
        return { path: input.path, content: KIT_FILE_NOTE };
      }
      const sandbox = requireSandbox(ctx);
      const content = await sandbox.filesystem.readFile(input.path);
      return { path: input.path, content };
    },
  });

  registry.register({
    name: 'create_directory',
    description: 'Create a directory inside the generation sandbox workspace.',
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      const created = await sandbox.filesystem.createDirectory(input.path);
      return { created };
    },
  });

  registry.register({
    name: 'write_file',
    description: 'Create or overwrite a file inside the generation sandbox workspace.',
    inputSchema: z.object({
      path: z.string().min(1),
      content: z.string(),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      return sandbox.filesystem.writeFile(input.path, input.content);
    },
  });

  registry.register({
    name: 'edit_file',
    description: 'Replace an exact text segment in an existing sandbox file.',
    inputSchema: z.object({
      path: z.string().min(1),
      searchText: z.string().min(1),
      replaceText: z.string(),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      return sandbox.filesystem.editFile(input.path, input.searchText, input.replaceText);
    },
  });

  registry.register({
    name: 'delete_file',
    description: 'Delete a specific file inside the generation sandbox workspace.',
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      await sandbox.filesystem.deleteFile(input.path);
      return { deleted: input.path };
    },
  });

  registry.register({
    name: 'inspect_project_structure',
    description: 'Inspect the directory tree of the generated project in the sandbox.',
    inputSchema: z.object({
      maxDepth: z.number().int().min(1).max(6).default(4),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      const tree = await sandbox.filesystem.inspectTree('.', input.maxDepth);
      return { tree };
    },
  });

  // Read-only file access for QA
  registry.register({
    name: 'read_project_file',
    description: 'Read a project file in read-only mode for QA verification.',
    inputSchema: z.object({
      path: z.string().min(1),
    }),
    allowedAgents: ['qa'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      const content = await sandbox.filesystem.readFile(input.path);
      return { path: input.path, content };
    },
  });
}
