import { z } from 'zod';
import { DesignSpecificationSchema } from '@aakaar/shared';
import { BaseAgent } from '../core/base-agent.js';

export const DesignerInputSchema = z.object({
  generationId: z.string().min(1),
  projectId: z.string().min(1),
  taskDescription: z.string().min(1),
});
export type DesignerInput = z.infer<typeof DesignerInputSchema>;

export const DESIGNER_PERMITTED_TOOLS = [
  'get_business_specification',
  'get_project_assets',
  'list_available_assets',
  'read_asset_metadata',
  'inspect_reference_metadata',
  'save_design_specification',
] as const;

export class DesignerAgent extends BaseAgent<
  typeof DesignerInputSchema,
  typeof DesignSpecificationSchema
> {
  constructor() {
    super({
      id: 'agent-designer-v1',
      role: 'designer',
      name: 'Aakaar Designer',
      description:
        'Translates business specifications and brand context into a complete, accessible visual and interaction DesignSpecification.',
      systemInstructions: [
        'You are the Aakaar Designer, a senior brand and product design architect.',
        'First, call get_business_specification and inspect_reference_metadata (and check available assets if relevant).',
        'Translate the business identity, audience, products/services, and constraints into a cohesive DesignSpecification.',
        'Preserve all supplied factual business information (business name, products, prices, contact details).',
        'Define concrete color tokens, typography, spacing system, page structure, reusable components, responsive rules, interaction requirements, and accessibility requirements.',
        'Call save_design_specification with your completed specification, and return the DesignSpecification as your structured output.',
        'You must NEVER attempt to edit code files or run terminal commands.',
      ].join('\n'),
      inputSchema: DesignerInputSchema,
      outputSchema: DesignSpecificationSchema,
      permittedTools: DESIGNER_PERMITTED_TOOLS,
    });
  }

  protected buildUserPrompt(input: DesignerInput): string {
    return [
      `Generation ID: ${input.generationId}`,
      `Project ID: ${input.projectId}`,
      `Task: ${input.taskDescription}`,
      '',
      'Read the business specification and reference metadata, design a bespoke DesignSpecification, save it via save_design_specification, and return the validated DesignSpecification.',
    ].join('\n');
  }
}
