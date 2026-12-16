import { describe, expect, it } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import {
  assertValidGenerationTransition,
  InMemoryAakaarRepository,
} from '../../packages/database/src/index.js';
import { WorkflowTransitionError } from '@aakaar/shared';
import { createDefaultToolRegistry } from '../../packages/tools/src/index.js';
import { GenerationWorkflowRunner } from '../../packages/workflow/src/index.js';

describe('Workflow State Transitions, Delegation & Repair Limits', () => {
  it('enforces valid generation state transitions', () => {
    expect(() => assertValidGenerationTransition('pending', 'planning')).not.toThrow();
    expect(() => assertValidGenerationTransition('completed', 'building')).toThrow(
      WorkflowTransitionError
    );
    expect(() => assertValidGenerationTransition('pending', 'completed')).toThrow(
      WorkflowTransitionError
    );
  });

  it('executes full sequential delegation and enforces max repair attempts (2)', async () => {
    const repo = new InMemoryAakaarRepository();
    const registry = createDefaultToolRegistry();
    const project = await repo.createProject({
      name: 'Repair Test Bakery',
      businessSpec: {
        businessName: 'Repair Test Bakery',
        industry: 'Bakery',
        description: 'Fresh bread',
        targetAudience: 'Locals',
        brandTone: 'Warm',
        productsOrServices: [{ name: 'Loaf', description: 'Sourdough' }],
      },
    });
    const generation = await repo.createGeneration({
      projectId: project.id,
      maxRepairAttempts: 2,
    });

    let orchCall = 0;
    const orchestratorModel = new MockLanguageModelV1({
      doGenerate: async () => {
        orchCall += 1;
        // 1: designer, 2: builder, 3: qa, 4: repair 1, 5: qa, 6: repair 2, 7: qa, 8: repair 3 (exceeds limit!)
        const decisions = [
          { decision: 'delegate', agent: 'designer', task: 'Design', reason: 'Step 1' },
          { decision: 'delegate', agent: 'builder', task: 'Build', reason: 'Step 2' },
          { decision: 'delegate', agent: 'qa', task: 'QA 1', reason: 'Step 3' },
          { decision: 'request_repair', task: 'Repair 1', reason: 'Fix mobile overflow' },
          { decision: 'delegate', agent: 'qa', task: 'QA 2', reason: 'Re-verify' },
          { decision: 'request_repair', task: 'Repair 2', reason: 'Fix contrast' },
          { decision: 'delegate', agent: 'qa', task: 'QA 3', reason: 'Re-verify 2' },
          { decision: 'request_repair', task: 'Repair 3', reason: 'Exceeds max repairs' },
        ];
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 20, completionTokens: 20 },
          text: JSON.stringify(decisions[orchCall - 1]),
        };
      },
    });

    const designerModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 20, completionTokens: 20 },
        text: JSON.stringify({
          version: 1,
          designDirection: 'Warm',
          brandInterpretation: 'Craft',
          colorTokens: {
            primary: '#111',
            secondary: '#222',
            accent: '#333',
            background: '#fff',
            surface: '#fafafa',
            textPrimary: '#000',
            textSecondary: '#555',
          },
          typography: { headingFont: 'Serif', bodyFont: 'Sans', scale: { h1: '2rem' } },
          spacingSystem: { unit: '8px', sectionPadding: '32px', containerMaxWidth: '960px' },
          pageStructure: [
            {
              route: '/',
              title: 'Home',
              sections: [{ name: 'Hero', purpose: 'Intro', contentSummary: 'Welcome' }],
            },
          ],
          componentSpecifications: [],
          responsiveRules: ['Mobile stack'],
          interactionRequirements: ['Nav'],
          accessibilityRequirements: ['Alt text'],
        }),
      }),
    });

    const builderModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 20, completionTokens: 20 },
        text: JSON.stringify({
          filesCreated: ['index.html'],
          filesModified: [],
          dependenciesAdded: [],
          buildResult: { success: true, exitCode: 0, summary: 'Built' },
          errorsEncountered: [],
          remainingWork: [],
        }),
      }),
    });

    const qaModel = new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 20, completionTokens: 20 },
        text: JSON.stringify({
          status: 'failed',
          summary: 'Issue found',
          issues: [
            {
              severity: 'high',
              category: 'responsive',
              description: 'Overflow',
              affected_page: '/',
              suggested_fix: 'Fix CSS',
            },
          ],
        }),
      }),
    });

    const workflow = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: registry,
      models: {
        orchestrator: orchestratorModel,
        designer: designerModel,
        builder: builderModel,
        qa: qaModel,
      },
    });

    const finalGen = await workflow.run({
      generationId: generation.id,
      projectId: project.id,
    });

    expect(finalGen.status).toBe('failed');
    expect(finalGen.repairAttempts).toBe(2);
    expect(finalGen.errorMessage).toContain('Maximum repair attempts (2) reached');
  });
});
