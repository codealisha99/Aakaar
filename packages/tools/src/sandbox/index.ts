import { z } from 'zod';
import { SandboxError } from '@aakaar/shared';
import { ToolExecutionContext, ToolRegistry } from '../registry/index.js';

function requireSandbox(ctx: ToolExecutionContext) {
  if (!ctx.sandboxManager) {
    throw new SandboxError('SandboxManager is not configured in ToolExecutionContext.');
  }
  return ctx.sandboxManager.get(ctx.generationId);
}

export function registerSandboxTools(registry: ToolRegistry): void {
  registry.register({
    name: 'run_approved_command',
    description: 'Run an allowlisted terminal command inside the isolated sandbox container.',
    inputSchema: z.object({
      command: z.string().min(1),
      args: z.array(z.string()).default([]),
      cwd: z.string().optional(),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      return sandbox.terminal.runApprovedCommand(sandbox.session, input.command, input.args, {
        cwd: input.cwd,
      });
    },
  });

  registry.register({
    name: 'install_approved_dependencies',
    description: 'Install approved npm dependencies inside the sandbox container.',
    inputSchema: z.object({
      packages: z.array(z.string().min(1)),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      return sandbox.build.installDependencies(sandbox.session, input.packages);
    },
  });

  registry.register({
    name: 'run_build',
    description: 'Execute the website build script inside the sandbox container.',
    inputSchema: z.object({
      buildScript: z.string().default('build'),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      return sandbox.build.runBuild(sandbox.session, input.buildScript);
    },
  });

  registry.register({
    name: 'get_build_result',
    description: 'Retrieve the most recent build result from the sandbox.',
    inputSchema: z.object({}),
    allowedAgents: ['builder'],
    execute: async (_input, ctx) => {
      const sandbox = requireSandbox(ctx);
      return sandbox.build.getLastBuildResult() ?? { status: 'no_build_run_yet' };
    },
  });

  registry.register({
    name: 'get_sandbox_status',
    description: 'Check the current status of the generation sandbox container.',
    inputSchema: z.object({}),
    allowedAgents: ['builder'],
    execute: async (_input, ctx) => {
      if (!ctx.sandboxManager) {
        throw new SandboxError('SandboxManager is not configured in ToolExecutionContext.');
      }
      const status = await ctx.sandboxManager.getStatus(ctx.generationId);
      const sandbox = ctx.sandboxManager.get(ctx.generationId);
      return {
        generationId: ctx.generationId,
        provider: ctx.sandboxManager.providerName,
        status,
        preview: sandbox.preview.getPreviewInfo(),
      };
    },
  });

  registry.register({
    name: 'publish_preview',
    description: 'Start the preview server inside the sandbox and return connection details.',
    inputSchema: z.object({
      command: z.string().default('node'),
      args: z.array(z.string()).default(['server.mjs']),
      containerPort: z.number().int().min(1).max(65535).default(3000),
    }),
    allowedAgents: ['builder'],
    execute: async (input, ctx) => {
      const sandbox = requireSandbox(ctx);
      const info = await sandbox.preview.startPreview(sandbox.session, {
        command: input.command,
        args: input.args,
        containerPort: input.containerPort,
      });
      if (ctx.store) {
        await ctx.store.updateGenerationStatus(ctx.generationId, 'building', {
          previewUrl: info.url,
        });
      }
      return info;
    },
  });

  // QA read-only preview inspection
  registry.register({
    name: 'inspect_preview',
    description: 'Inspect the running preview server URL and status.',
    inputSchema: z.object({}),
    allowedAgents: ['qa'],
    execute: async (_input, ctx) => {
      const sandbox = requireSandbox(ctx);
      const preview = sandbox.preview.getPreviewInfo();
      if (!preview) {
        return { available: false, message: 'No preview server is currently running.' };
      }
      return { available: true, ...preview };
    },
  });
}
