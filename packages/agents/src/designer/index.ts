import { z } from 'zod';
import { BusinessSpecificationSchema, DesignSpecificationSchema } from '@aakaar/shared';
import { STYLE_PRESETS, presetMenu, sectionMenu } from '@aakaar/design-kit';
import { BaseAgent } from '../core/base-agent.js';
import { ownerPhotoBrief, ownerImages } from '../core/owner-photos.js';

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
        'DESIGN KIT (mandatory): pick exactly one style preset from the supplied menu that best fits the industry, audience and brand tone, and set stylePresetId to its id. Prefer presets whose "Best for" matches; never pick one whose "Avoid for" matches.',
        'Adopt the preset: typography.headingFont and bodyFont are the preset fonts; colorTokens start from the preset palette. Only swap primary/accent for supplied brand colours, keeping text contrast at WCAG AA.',
        'For every pageStructure section set kitVariant to a section variant id from the menu (★ marks the preset\'s recommendations). Vary variants across pages; do not repeat the same variant on one page; one nav and one footer variant site-wide.',
        'Write designDirection in the preset\'s voice and list the preset signature moves you want in builderInstructions.',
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
      ownerPhotoBrief(input.businessSpec)
        ? `\n${ownerPhotoBrief(input.businessSpec)}\nPlan hero, gallery and about sections around these photos and describe their placement in assetUsage; leave photoQueries empty.`
        : '',
      input.availableAssets.length === 0 && ownerImages(input.businessSpec).length === 0
        ? 'No photos were supplied: set photoQueries to 4-6 concrete stock-photo searches of 2-5 words describing things a camera can see for this business (e.g. "sourdough loaves cooling rack", "physiotherapist treating knee"); no brand or business names. Real photos found for them fill the photo slots; the kit\'s abstract art covers the rest. Say so in assetUsage.'
        : '',
      `\nSTYLE PRESET MENU:\n${presetMenu(STYLE_PRESETS)}`,
      `\nSECTION VARIANT MENU:\n${sectionMenu()}`,
      '',
      'Design a complete, implementation-ready DesignSpecification (including MotionSpecification, FactProvenance, BuilderInstructions, and UnresolvedQuestions) and return the validated JSON.',
    ]
      .filter(Boolean)
      .join('\n');
  }
}
