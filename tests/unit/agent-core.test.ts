import { describe, expect, it } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import {
  BuilderAgent,
  DesignerAgent,
  OrchestratorAgent,
  QAAgent,
} from '../../packages/agents/src/index.js';
import { InMemoryAakaarRepository } from '../../packages/database/src/index.js';
import {
  BusinessSpecificationSchema,
  DesignSpecificationSchema,
  OrchestratorDecisionSchema,
  QAReportSchema,
  ValidationError,
} from '@aakaar/shared';
import { createDefaultToolRegistry } from '../../packages/tools/src/index.js';

describe('Agent Core & Schemas', () => {
  it('validates BusinessSpecification, DesignSpecification, OrchestratorDecision, and QAReport schemas', () => {
    const biz = BusinessSpecificationSchema.parse({
      businessName: 'Test Co',
      industry: 'SaaS',
      description: 'Cloud tools',
      targetAudience: 'Developers',
      brandTone: 'Crisp',
      productsOrServices: [{ name: 'CLI', description: 'Fast CLI' }],
    });
    expect(biz.pagesRequested).toEqual(['home']);

    const decision = OrchestratorDecisionSchema.parse({
      decision: 'delegate',
      agent: 'designer',
      task: 'Create design spec',
      reason: 'Missing design spec',
    });
    expect(decision.agent).toBe('designer');

    const qa = QAReportSchema.parse({
      status: 'failed',
      summary: 'Overflow on mobile',
      issues: [
        {
          severity: 'high',
          category: 'responsive',
          description: 'Horizontal scroll at 375px',
          affected_page: '/',
          suggested_fix: 'Use max-width: 100%',
        },
      ],
    });
    expect(qa.issues).toHaveLength(1);
    expect(() => DesignSpecificationSchema.parse({})).toThrow();
  });

  it('executes OrchestratorAgent with mocked LLM and returns validated structured output + metadata', async () => {
    const agent = new OrchestratorAgent();
    const registry = createDefaultToolRegistry();
    const repo = new InMemoryAakaarRepository();

    const mockModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 50, completionTokens: 25 },
        text: JSON.stringify({
          decision: 'delegate',
          agent: 'designer',
          task: 'Design the site',
          reason: 'No design spec exists yet',
          expected_output: 'DesignSpecification',
        }),
      }),
    });

    const result = await agent.execute(
      {
        generationId: 'gen_1',
        projectId: 'proj_1',
        iteration: 1,
        repairAttempts: 0,
        maxRepairAttempts: 2,
        hasDesignSpec: false,
        hasBuild: false,
        goal: 'Build site',
      },
      {
        model: mockModel,
        toolRegistry: registry,
        toolContext: { generationId: 'gen_1', projectId: 'proj_1', store: repo },
      }
    );

    expect(result.output.decision).toBe('delegate');
    expect(result.output.agent).toBe('designer');
    expect(result.metadata.agentRole).toBe('orchestrator');
    expect(result.metadata.usage?.totalTokens).toBe(75);
  });

  it('rejects invalid agent output with ValidationError', async () => {
    const agent = new QAAgent();
    const registry = createDefaultToolRegistry();
    const badModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 10, completionTokens: 5 },
        text: JSON.stringify({ invalid: true }),
      }),
    });

    await expect(
      agent.execute(
        {
          generationId: 'gen_1',
          projectId: 'proj_1',
          taskDescription: 'Test site',
          requirementsSummary: 'Bakery site',
        },
        {
          model: badModel,
          toolRegistry: registry,
          toolContext: { generationId: 'gen_1', projectId: 'proj_1' },
        }
      )
    ).rejects.toThrow(ValidationError);
  });

  it('ensures each of the four agents has distinct permitted tools', () => {
    const orch = new OrchestratorAgent();
    const designer = new DesignerAgent();
    const builder = new BuilderAgent();
    const qa = new QAAgent();

    expect(orch.permittedTools).toContain('delegate_to_designer');
    expect(orch.permittedTools).not.toContain('write_file');

    // The workflow persists the design specification itself; the designer no longer calls save_design_specification.
    expect(designer.permittedTools).not.toContain('save_design_specification');
    expect(designer.permittedTools).not.toContain('run_approved_command');

    expect(builder.permittedTools).toContain('write_file');
    expect(builder.permittedTools).not.toContain('mark_generation_complete');

    expect(qa.permittedTools).toContain('run_playwright_test');
    expect(qa.permittedTools).not.toContain('write_file');
  });
});
