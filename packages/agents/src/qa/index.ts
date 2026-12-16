import { z } from 'zod';
import { QAReportSchema } from '@aakaar/shared';
import { BaseAgent } from '../core/base-agent.js';

export const QAInputSchema = z.object({
  generationId: z.string().min(1),
  projectId: z.string().min(1),
  taskDescription: z.string().min(1),
  previewUrl: z.string().optional(),
  requirementsSummary: z.string().min(1),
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
        'First call inspect_preview (or use the provided previewUrl), open_browser, and run_playwright_test on the preview URL.',
        'Also inspect_page, inspect_console, and check_responsive_viewport for mobile (375x812) and desktop (1280x800).',
        'Compare the rendered page against the requirementsSummary. Report any critical, high, medium, or low issues with concrete affected_page and suggested_fix.',
        'Call create_qa_report to persist your findings, and return the validated QAReport.',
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
      `Preview URL: ${input.previewUrl ?? '(call inspect_preview to discover)'}`,
      `Requirements Summary:\n${input.requirementsSummary}`,
      '',
      'Run Playwright browser checks against the live preview, inspect console and responsive viewports, save the report via create_qa_report, and return QAReport.',
    ].join('\n');
  }
}
