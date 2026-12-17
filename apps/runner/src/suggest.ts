import { z } from 'zod';
import {
  createOpenRouterClient,
  ModelExecutionService,
} from '@aakaar/ai';
import { createNeonDb, PostgresAakaarRepository } from '@aakaar/database';
import {
  AakaarError,
  ConsoleLogger,
  EditQuestionSchema,
  type EditSuggestions,
  NotFoundError,
} from '@aakaar/shared';

export const SuggestRequestSchema = z.object({
  generationId: z.string().min(1).max(64),
});

const SuggestionOutputSchema = z.object({
  questions: z.array(EditQuestionSchema).min(3).max(5),
});

const SUGGEST_ATTEMPTS = 2; // one retry when the model output is invalid or the call fails

const SYSTEM_PROMPT = [
  'You help a small business owner refine the website that was just generated for them.',
  'Ask 3 to 5 short, concrete questions whose answers would change the site: missing business details,',
  'sections or pages the site lacks, or QA issues the owner must decide on.',
  'Never ask about facts already present in the business specification.',
  'Each question has 2 to 4 short options (under 120 characters each). Set allowFreeText to true when an open answer makes sense.',
  'Use ids q1, q2, ... in order. Return only the structured JSON.',
].join('\n');

/** One structured LLM call grounded in the business spec, design spec and latest QA report of a generation. */
export async function suggestEditQuestions(generationId: string): Promise<EditSuggestions> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not configured on the runner.');
  const logger = new ConsoleLogger('AakaarRunnerSuggest');
  const repository = new PostgresAakaarRepository(createNeonDb(databaseUrl));

  const generation = await repository.getGeneration(generationId);
  if (!generation) throw new NotFoundError('Generation', generationId);
  const project = await repository.getProject(generation.projectId);
  if (!project) throw new NotFoundError('Project', generation.projectId);
  const designSpec = await repository.getDesignSpecification(generationId);
  const qaReport = await repository.getQAReport(generationId);

  const modelProvider = createOpenRouterClient();
  const executionService = new ModelExecutionService({ defaultProvider: modelProvider, logger });
  const prompt = [
    `Business specification:\n${JSON.stringify(project.businessSpec, null, 2)}`,
    `Design specification (pages and sections):\n${JSON.stringify(
      designSpec ? { pageStructure: designSpec.pageStructure, designDirection: designSpec.designDirection } : null,
      null,
      2
    )}`,
    `Latest QA report:\n${JSON.stringify(
      qaReport ? { status: qaReport.status, summary: qaReport.summary, issues: qaReport.issues } : null,
      null,
      2
    )}`,
  ].join('\n\n');

  let lastError = 'unknown error';
  for (let attempt = 1; attempt <= SUGGEST_ATTEMPTS; attempt++) {
    try {
      const result = await executionService.executeStructured({
        agentName: 'Aakaar Site Editor',
        agentRole: 'qa',
        system: SYSTEM_PROMPT,
        prompt,
        outputSchema: SuggestionOutputSchema,
        modelProvider,
        // Our loop owns the retry; the service must not retry invalid output on its own.
        retryPolicy: { maxRetries: 0 },
        logger,
      });
      return { generationId, questions: result.output.questions };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      logger.warn('Suggestion attempt failed', { generationId, attempt, error: lastError });
    }
  }
  throw new AakaarError('PROVIDER_ERROR', `Could not generate suggestions: ${lastError}`);
}
