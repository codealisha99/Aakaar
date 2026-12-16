import { z } from 'zod';
import { OrchestratorDecisionSchema } from '@aakaar/shared';
import { BaseAgent } from '../core/base-agent.js';

export const OrchestratorInputSchema = z.object({
  generationId: z.string().min(1),
  projectId: z.string().min(1),
  iteration: z.number().int().min(1),
  repairAttempts: z.number().int().min(0),
  maxRepairAttempts: z.number().int().min(0),
  hasDesignSpec: z.boolean(),
  hasBuild: z.boolean(),
  lastQAReport: z
    .object({
      status: z.enum(['passed', 'failed', 'needs_review']),
      summary: z.string(),
      issueCount: z.number().int().min(0),
    })
    .optional(),
  goal: z.string().min(1),
});
export type OrchestratorInput = z.infer<typeof OrchestratorInputSchema>;

export const ORCHESTRATOR_PERMITTED_TOOLS = [
  'get_project_state',
  'get_generation_status',
  'create_task',
  'get_task_status',
  'list_tasks',
  'delegate_to_designer',
  'delegate_to_builder',
  'delegate_to_qa',
  'get_agent_result',
  'request_repair',
  'mark_generation_complete',
  'mark_generation_failed',
] as const;

export class OrchestratorAgent extends BaseAgent<
  typeof OrchestratorInputSchema,
  typeof OrchestratorDecisionSchema
> {
  constructor() {
    super({
      id: 'agent-orchestrator-v1',
      role: 'orchestrator',
      name: 'Aakaar Orchestrator',
      description:
        'Central decision-making agent that inspects project state, plans tasks, delegates to Designer/Builder/QA, evaluates outputs, and decides repairs or completion.',
      systemInstructions: [
        'You are the Aakaar Orchestrator, the central decision-making agent for an AI-native website generation platform.',
        'Your job is to inspect the current generation state, tasks, and results using your tools, and decide the next valid step.',
        'Typical lifecycle: if no DesignSpecification exists, delegate to "designer". Once DesignSpecification exists and no build exists, delegate to "builder". Once built with preview available, delegate to "qa".',
        'If QA reports status "failed" or critical/high issues and repairAttempts < maxRepairAttempts, use decision "request_repair" targeting "builder" with clear repair instructions.',
        'If QA passes (or needs_review with no critical issues), call mark_generation_complete and return decision "complete".',
        'If repairAttempts >= maxRepairAttempts and QA still fails, or an unrecoverable error occurs, call mark_generation_failed and return decision "fail".',
        'Always base your decision on inspected tool state. Return a valid OrchestratorDecision JSON object.',
      ].join('\n'),
      inputSchema: OrchestratorInputSchema,
      outputSchema: OrchestratorDecisionSchema,
      permittedTools: ORCHESTRATOR_PERMITTED_TOOLS,
    });
  }

  protected buildUserPrompt(input: OrchestratorInput): string {
    return [
      `Generation ID: ${input.generationId}`,
      `Project ID: ${input.projectId}`,
      `Iteration: ${input.iteration}`,
      `Repair Attempts: ${input.repairAttempts} / ${input.maxRepairAttempts}`,
      `Has Design Specification: ${input.hasDesignSpec}`,
      `Has Build/Preview: ${input.hasBuild}`,
      input.lastQAReport
        ? `Last QA Report: status=${input.lastQAReport.status}, issues=${input.lastQAReport.issueCount}, summary=${input.lastQAReport.summary}`
        : 'Last QA Report: none',
      `Goal: ${input.goal}`,
      '',
      'Inspect the project state and tasks, record your delegation or completion tool call if appropriate, and return your structured OrchestratorDecision.',
    ].join('\n');
  }
}
