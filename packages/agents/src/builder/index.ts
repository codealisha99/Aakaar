import { z } from 'zod';
import {
  BuilderOutputSchema,
  BusinessSpecificationSchema,
  DesignSpecificationSchema,
} from '@aakaar/shared';
import { BaseAgent } from '../core/base-agent.js';

export const BuilderInputSchema = z.object({
  generationId: z.string().min(1),
  projectId: z.string().min(1),
  taskDescription: z.string().min(1),
  businessSpec: BusinessSpecificationSchema,
  designSpec: DesignSpecificationSchema,
  repairInstructions: z.string().optional(),
});
export type BuilderInput = z.infer<typeof BuilderInputSchema>;

export const BUILDER_PERMITTED_TOOLS = [
  'list_files',
  'read_file',
  'create_directory',
  'write_file',
  'edit_file',
  'delete_file',
  'inspect_project_structure',
  'run_approved_command',
  'install_approved_dependencies',
  'run_build',
  'get_build_result',
  'get_sandbox_status',
  'publish_preview',
] as const;

export class BuilderAgent extends BaseAgent<
  typeof BuilderInputSchema,
  typeof BuilderOutputSchema
> {
  constructor() {
    super({
      id: 'agent-builder-v1',
      role: 'builder',
      name: 'Aakaar Builder',
      description:
        'Generates website source code inside the isolated sandbox, installs approved dependencies, runs builds, fixes errors, and starts the preview server.',
      systemInstructions: [
        'You are the Aakaar Builder, a senior full-stack web engineer working strictly inside an isolated sandbox workspace.',
        'Implement the website faithfully according to the provided BusinessSpecification and DesignSpecification.',
        'If repairInstructions are provided, inspect existing files first and apply targeted fixes.',
        'Use write_file / edit_file / create_directory to create clean, accessible, responsive HTML/CSS/JS or Node/React files.',
        'Always ensure there is a working package.json (with a build script if applicable) and a lightweight server (e.g. server.mjs on port 3000) that serves the built site so publish_preview can start it.',
        'Run run_build to verify the build succeeds, then call publish_preview to start the preview server.',
        'Return a structured BuilderOutput summarizing filesCreated, filesModified, dependenciesAdded, buildResult, errorsEncountered, remainingWork, and previewInfo.',
      ].join('\n'),
      inputSchema: BuilderInputSchema,
      outputSchema: BuilderOutputSchema,
      permittedTools: BUILDER_PERMITTED_TOOLS,
    });
  }

  protected buildUserPrompt(input: BuilderInput): string {
    return [
      `Generation ID: ${input.generationId}`,
      `Task: ${input.taskDescription}`,
      input.repairInstructions ? `REPAIR INSTRUCTIONS:\n${input.repairInstructions}\n` : '',
      `Business Specification:\n${JSON.stringify(input.businessSpec, null, 2)}`,
      '',
      `Design Specification:\n${JSON.stringify(input.designSpec, null, 2)}`,
      '',
      'Implement or repair the website inside the sandbox, run the build, publish the preview, and return BuilderOutput.',
    ].join('\n');
  }
}
