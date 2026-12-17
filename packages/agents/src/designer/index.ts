import { z } from 'zod';
import { BusinessSpecificationSchema, DesignSpecificationSchema } from '@aakaar/shared';
import { BaseAgent } from '../core/base-agent.js';

export const DesignerInputSchema = z.object({
  generationId: z.string().min(1),
  projectId: z.string().min(1),
  taskDescription: z.string().min(1),
  businessSpec: BusinessSpecificationSchema.optional(),
  availableAssets: z.array(z.string()).default([]),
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
        'Use the supplied BusinessSpecification and availableAssets context directly; only call retrieval tools if context was omitted.',
        'Translate the business identity, audience, customer journey, products/services, and constraints into a cohesive DesignSpecification.',
        'Preserve all supplied factual business information (business name, products, prices, contact details) and tag fact provenance as owner_confirmed, inferred, unknown, or needs_confirmation.',
        'Never invent missing street addresses, phone numbers, emails, operating hours, testimonials, awards, or uploaded assets.',
        'Include businessIdentity, audienceProfile, customerJourney, motionSpecification, assetUsage, contentSpecification, builderInstructions, unresolvedQuestions, colorTokens, typography, spacingSystem, pageStructure, componentSpecifications, responsiveRules, interactionRequirements, and accessibilityRequirements.',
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
      input.businessSpec
        ? `\nPersisted BusinessSpecification:\n${JSON.stringify(input.businessSpec, null, 2)}`
        : '',
      `\nAvailable Assets: ${JSON.stringify(input.availableAssets)}`,
      '',
      'Design a complete, implementation-ready DesignSpecification (including MotionSpecification, FactProvenance, BuilderInstructions, and UnresolvedQuestions) and return the validated JSON.',
    ]
      .filter(Boolean)
      .join('\n');
  }
}
