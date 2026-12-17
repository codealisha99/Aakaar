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
        'Treat the provided BusinessSpecification and DesignSpecification as a strict engineering contract — NEVER omit required pages, sections, components, colorTokens, typography, spacingSystem, responsiveRules, interactionRequirements, or accessibilityRequirements.',
        'If repairInstructions are provided, inspect existing files first and apply targeted fixes addressing every failed requirement ID, violation, build error, and QA failure.',
        'Generate complete, semantic, accessible HTML/CSS/JS (or framework source) with centralized CSS design tokens, functional navigation, working interactive forms/CTAs, responsive breakpoints, and a static-capable server.mjs on port 3000.',
        'Never use a fake build script (such as echo or console.log). Provide either a real framework build or genuine static HTML/CSS/JS entrypoints.',
        'Run run_build to verify the build succeeds, then call publish_preview to start the preview server.',
        'Return a structured BuilderOutput including implementationManifest (requiredPages, implementedPages, requiredSections, implementedSections, requiredComponents, implementedComponents, requiredInteractions, implementedInteractions, designTokensUsed, outstandingRequirements).',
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
