import { z } from 'zod';
import { DesignSpecificationSchema, NotFoundError } from '@aakaar/shared';
import { ToolExecutionContext, ToolRegistry } from '../registry/index.js';

function requireStore(ctx: ToolExecutionContext) {
  if (!ctx.store) {
    throw new Error('ProjectStateStore is not configured in ToolExecutionContext.');
  }
  return ctx.store;
}

export function registerProjectTools(registry: ToolRegistry): void {
  // Orchestrator tools
  registry.register({
    name: 'get_project_state',
    description: 'Inspect the current project details and business specification.',
    inputSchema: z.object({ projectId: z.string().optional() }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const id = input.projectId ?? ctx.projectId;
      const project = await store.getProject(id);
      if (!project) throw new NotFoundError('Project', id);
      const designSpec = await store.getDesignSpecification(ctx.generationId);
      const qaReport = await store.getQAReport(ctx.generationId);
      return { project, hasDesignSpec: Boolean(designSpec), hasQAReport: Boolean(qaReport) };
    },
  });

  registry.register({
    name: 'get_generation_status',
    description: 'Get the current generation status, iteration count, and repair attempts.',
    inputSchema: z.object({ generationId: z.string().optional() }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const id = input.generationId ?? ctx.generationId;
      const generation = await store.getGeneration(id);
      if (!generation) throw new NotFoundError('Generation', id);
      return generation;
    },
  });

  registry.register({
    name: 'create_task',
    description: 'Create a tracked task for an agent with optional dependencies.',
    inputSchema: z.object({
      assignedAgent: z.enum(['orchestrator', 'designer', 'builder', 'qa']),
      title: z.string().min(1),
      description: z.string().min(1),
      dependsOn: z.array(z.string()).default([]),
      expectedOutput: z.string().optional(),
    }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      return store.createTask({
        generationId: ctx.generationId,
        assignedAgent: input.assignedAgent,
        title: input.title,
        description: input.description,
        status: 'pending',
        dependsOn: input.dependsOn,
        retryCount: 0,
        expectedOutput: input.expectedOutput,
      });
    },
  });

  registry.register({
    name: 'get_task_status',
    description: 'Retrieve the status of a specific task by ID.',
    inputSchema: z.object({ taskId: z.string().min(1) }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const task = await store.getTask(input.taskId);
      if (!task) throw new NotFoundError('Task', input.taskId);
      return task;
    },
  });

  registry.register({
    name: 'list_tasks',
    description: 'List all tasks for the current generation.',
    inputSchema: z.object({}),
    allowedAgents: ['orchestrator'],
    execute: async (_input, ctx) => {
      const store = requireStore(ctx);
      return store.listTasks(ctx.generationId);
    },
  });

  registry.register({
    name: 'delegate_to_designer',
    description: 'Delegate design specification creation to the Designer agent.',
    inputSchema: z.object({
      task: z.string().min(1),
      reason: z.string().min(1),
      expectedOutput: z.string().default('DesignSpecification'),
    }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      return store.recordDelegation({
        generationId: ctx.generationId,
        targetAgent: 'designer',
        task: input.task,
        reason: input.reason,
        expectedOutput: input.expectedOutput,
      });
    },
  });

  registry.register({
    name: 'delegate_to_builder',
    description: 'Delegate website code implementation and build to the Builder agent.',
    inputSchema: z.object({
      task: z.string().min(1),
      reason: z.string().min(1),
      expectedOutput: z.string().default('BuilderOutput'),
    }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      return store.recordDelegation({
        generationId: ctx.generationId,
        targetAgent: 'builder',
        task: input.task,
        reason: input.reason,
        expectedOutput: input.expectedOutput,
      });
    },
  });

  registry.register({
    name: 'delegate_to_qa',
    description: 'Delegate browser verification and QA testing to the QA agent.',
    inputSchema: z.object({
      task: z.string().min(1),
      reason: z.string().min(1),
      expectedOutput: z.string().default('QAReport'),
    }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      return store.recordDelegation({
        generationId: ctx.generationId,
        targetAgent: 'qa',
        task: input.task,
        reason: input.reason,
        expectedOutput: input.expectedOutput,
      });
    },
  });

  registry.register({
    name: 'get_agent_result',
    description: 'Retrieve the recorded result for a completed task.',
    inputSchema: z.object({ taskId: z.string().min(1) }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const result = await store.getTaskResult(input.taskId);
      if (!result) throw new NotFoundError('TaskResult', input.taskId);
      return result;
    },
  });

  registry.register({
    name: 'request_repair',
    description: 'Request a targeted repair from the Builder agent based on QA issues.',
    inputSchema: z.object({
      task: z.string().min(1),
      reason: z.string().min(1),
    }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      return store.recordDelegation({
        generationId: ctx.generationId,
        targetAgent: 'builder',
        task: input.task,
        reason: input.reason,
        expectedOutput: 'BuilderOutput',
        isRepair: true,
      });
    },
  });

  registry.register({
    name: 'mark_generation_complete',
    description: 'Mark the current generation as completed with an optional preview URL.',
    inputSchema: z.object({
      summary: z.string().min(1),
      previewUrl: z.string().optional(),
    }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const updated = await store.updateGenerationStatus(ctx.generationId, 'completed', {
        previewUrl: input.previewUrl,
      });
      return { status: updated.status, summary: input.summary, previewUrl: updated.previewUrl };
    },
  });

  registry.register({
    name: 'mark_generation_failed',
    description: 'Mark the current generation as failed with a clear error message.',
    inputSchema: z.object({
      reason: z.string().min(1),
    }),
    allowedAgents: ['orchestrator'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const updated = await store.updateGenerationStatus(ctx.generationId, 'failed', {
        errorMessage: input.reason,
      });
      return { status: updated.status, reason: input.reason };
    },
  });

  // Designer tools
  registry.register({
    name: 'get_business_specification',
    description: 'Read the structured business specification for the project.',
    inputSchema: z.object({ projectId: z.string().optional() }),
    allowedAgents: ['designer'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const id = input.projectId ?? ctx.projectId;
      const spec = await store.getBusinessSpecification(id);
      if (!spec) throw new NotFoundError('BusinessSpecification', id);
      return spec;
    },
  });

  registry.register({
    name: 'get_project_assets',
    description: 'List project assets stored in object storage.',
    inputSchema: z.object({ prefix: z.string().optional() }),
    allowedAgents: ['designer'],
    execute: async (input, ctx) => {
      if (!ctx.storage) return { assets: [] };
      const prefix = input.prefix ?? `projects/${ctx.projectId}/`;
      const keys = await ctx.storage.listObjects(prefix);
      return { assets: keys };
    },
  });

  registry.register({
    name: 'list_available_assets',
    description: 'List available brand or stock asset keys for this project.',
    inputSchema: z.object({}),
    allowedAgents: ['designer'],
    execute: async (_input, ctx) => {
      if (!ctx.storage) return { assets: [] };
      const keys = await ctx.storage.listObjects(`projects/${ctx.projectId}/`);
      return { assets: keys };
    },
  });

  registry.register({
    name: 'read_asset_metadata',
    description: 'Read metadata for a specific project asset.',
    inputSchema: z.object({ assetKey: z.string().min(1) }),
    allowedAgents: ['designer'],
    execute: async (input, ctx) => {
      if (!ctx.storage) return { assetKey: input.assetKey, exists: false };
      const data = await ctx.storage.getObject(input.assetKey);
      return {
        assetKey: input.assetKey,
        exists: data !== null,
        sizeBytes: data?.byteLength ?? 0,
      };
    },
  });

  registry.register({
    name: 'inspect_reference_metadata',
    description: 'Inspect supplied reference metadata from the business specification.',
    inputSchema: z.object({}),
    allowedAgents: ['designer'],
    execute: async (_input, ctx) => {
      const store = requireStore(ctx);
      const spec = await store.getBusinessSpecification(ctx.projectId);
      return {
        brandColors: spec?.brandColors ?? [],
        constraints: spec?.constraints ?? [],
        contactInfo: spec?.contactInfo ?? {},
      };
    },
  });

  registry.register({
    name: 'save_design_specification',
    description: 'Validate and save the completed DesignSpecification.',
    inputSchema: z.object({
      specification: DesignSpecificationSchema,
    }),
    allowedAgents: ['designer'],
    execute: async (input, ctx) => {
      const store = requireStore(ctx);
      const saved = await store.saveDesignSpecification(ctx.generationId, input.specification);
      return { saved: true, version: saved.version };
    },
  });
}
