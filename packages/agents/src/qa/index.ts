import { z } from 'zod';
import { QAReportSchema } from '@aakaar/shared';
import { BaseAgent } from '../core/base-agent.js';

export const QAInputSchema = z.object({
  generationId: z.string().min(1),
  projectId: z.string().min(1),
  taskDescription: z.string().min(1),
  previewUrl: z.string().optional(),
  requirementsSummary: z.string().min(1),
  browserEvidence: z.record(z.unknown()).optional(),
  buildValidationSummary: z.record(z.unknown()).optional(),
  designComplianceSummary: z.record(z.unknown()).optional(),
});
export type QAInput = z.infer<typeof QAInputSchema>;

export const QA_PERMITTED_TOOLS = [
  'inspect_preview',
  'open_browser',
  'navigate_browser',
  'take_screenshot',
  'inspect_console',
  'inspect_page',
  'run_playwright_test',
  'check_responsive_viewport',
  'read_project_file',
  'create_qa_report',
] as const;

export class QAAgent extends BaseAgent<typeof QAInputSchema, typeof QAReportSchema> {
  constructor() {
    super({
      id: 'agent-qa-v1',
      role: 'qa',
      name: 'Aakaar QA',
      description:
        'Independently validates the running website using Playwright browser automation, checks responsive viewports and console errors, and produces a structured QAReport.',
      systemInstructions: [
        'You are the Aakaar QA Agent, an independent quality and accessibility engineer.',
        'You have READ-ONLY access to project files and Playwright browser tools. Never attempt to modify source files.',
        'When browserEvidence, buildValidationSummary, and designComplianceSummary are provided, evaluate that deterministic evidence directly without re-running redundant browser checks.',
        'Compare the rendered results against requirementsSummary. Never report an untested or failed deterministic assertion as passed.',
        'Report any critical, high, medium, or low issues with concrete affected_page and suggested_fix, and return the validated QAReport.',
      ].join('\n'),
      inputSchema: QAInputSchema,
      outputSchema: QAReportSchema,
      permittedTools: QA_PERMITTED_TOOLS,
    });
  }

  protected buildUserPrompt(input: QAInput): string {
    return [
      `Generation ID: ${input.generationId}`,
      `Task: ${input.taskDescription}`,
      `Preview URL: ${input.previewUrl ?? '(none)'}`,
      `Requirements Summary:\n${input.requirementsSummary}`,
      input.browserEvidence
        ? `\nDeterministic Playwright Browser Evidence:\n${JSON.stringify(input.browserEvidence, null, 2)}`
        : '\nBrowser verification is not available in this environment (static validation only). Do NOT fail or report issues because a browser check could not run; base the verdict on the build validation and design compliance evidence, and set executionMode to "static_validation".',
      input.buildValidationSummary
        ? `\nBuild Validation Summary:\n${JSON.stringify(input.buildValidationSummary, null, 2)}`
        : '',
      input.designComplianceSummary
        ? `\nDesign Compliance Summary:\n${JSON.stringify(input.designComplianceSummary, null, 2)}`
        : '',
      '',
      'Evaluate the evidence, classify any failures or repair instructions, and return the validated QAReport.',
    ]
      .filter(Boolean)
      .join('\n');
  }
}
