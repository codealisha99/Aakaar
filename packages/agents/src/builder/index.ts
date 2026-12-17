import { z } from 'zod';
import {
  BuilderOutputSchema,
  BusinessSpecificationSchema,
  DesignSpecificationSchema,
} from '@aakaar/shared';
import { builderKitBrief, getPreset, photoBrief, presetBrief, type StockPhoto } from '@aakaar/design-kit';
import { BaseAgent } from '../core/base-agent.js';
import { ownerPhotoBrief } from '../core/owner-photos.js';

/** Kit context for the builder: full section sources on the first build, the short brief on repairs. */
export function builderKitContext(input: Pick<BuilderInput, 'designSpec' | 'repairInstructions' | 'revisionInstructions'>): string {
  const preset = input.designSpec.stylePresetId ? getPreset(input.designSpec.stylePresetId) : undefined;
  if (!preset) return '';
  if (input.repairInstructions || input.revisionInstructions) {
    return `${presetBrief(preset)}\nKeep using the kit tokens (var(--k-*)) and files in kit/; do not rewrite them.`;
  }
  const variantIds = input.designSpec.pageStructure.flatMap((page) =>
    page.sections.map((section) => section.kitVariant).filter((id): id is string => Boolean(id))
  );
  return builderKitBrief(preset, variantIds);
}

export const BuilderInputSchema = z.object({
  generationId: z.string().min(1),
  projectId: z.string().min(1),
  taskDescription: z.string().min(1),
  businessSpec: BusinessSpecificationSchema,
  designSpec: DesignSpecificationSchema,
  repairInstructions: z.string().optional(),
  /** Real stock photos found for a site whose owner supplied none (first build only). */
  stockPhotos: z.array(z.custom<StockPhoto>()).default([]),
  revisionInstructions: z.string().optional(),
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
        'Default stack: dependency-free static HTML/CSS/JS pages plus server.mjs (node:http, no imports beyond node: builtins) and a package.json whose "build" script genuinely validates the sources (e.g. "node --check server.mjs && node --check app.js"). Fonts load via CSS (e.g. Google Fonts <link>), never via npm.',
        'When a DESIGN KIT block is supplied, it overrides generic styling choices: build every section from its named kit variant, keep the kit class names and var(--k-*) tokens, link kit/preset.css, kit/base.css and kit/base.js (already in the workspace, served as static files), and replace every kit-art placeholder with a real asset or a file from assets/art/. Your own stylesheet only adds page-specific layout; never redefine the kit tokens.',
        'When an OWNER PHOTOS block is present, those real images are mandatory: reference their exact URLs and never substitute stock or placeholder art for them.',
        'Only call install_approved_dependencies for real allowlisted npm packages (react, vite, ...) when you deliberately choose a framework.',
        'Traceability contract (checked automatically): put data-section="<kebab-case section name>" on every DesignSpecification section element and data-component="<kebab-case component name>" on every component instance (e.g. section "ContactCta" -> data-section="contact-cta"; component "ClassCard" -> data-component="class-card").',
        'Revisions (REVISION REQUEST present): the sandbox already contains the previous version of the website. Do NOT rebuild from scratch. Read the files you must change, apply ONLY the requested changes with edit_file or write_file, keep the existing design, pages, sections, and content otherwise, then run_build and publish_preview.',
        'Repairs: shell inspection commands (sed, grep, node -e) are NOT allowed. Read only the files you must change, then fix them with write_file (full rewrite) or edit_file, then run_build and publish_preview. Never finish a repair without changing files.',
        'Workflow: (1) write ALL files with write_file right away — call write_file several times in the same step; do not explore an empty workspace first; (2) run_build; (3) publish_preview; (4) return BuilderOutput.',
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
      input.revisionInstructions
        ? `REVISION REQUEST (apply these requested changes to the existing files; keep everything else):\n${input.revisionInstructions}\n`
        : '',
      `Business Specification:\n${JSON.stringify(input.businessSpec, null, 2)}`,
      '',
      `Design Specification:\n${JSON.stringify(input.designSpec, null, 2)}`,
      '',
      builderKitContext(input),
      '',
      ownerPhotoBrief(input.businessSpec),
      photoBrief(input.stockPhotos),
      '',
      'Implement or repair the website inside the sandbox, run the build, publish the preview, and return BuilderOutput.',
    ].join('\n');
  }
}
