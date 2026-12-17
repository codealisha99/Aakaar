import { ConsoleLogger, AakaarError, NotFoundError } from '@aakaar/shared';
import { isAuthorized } from '../src/run-generation.js';
import { SuggestRequestSchema, suggestEditQuestions } from '../src/suggest.js';

const logger = new ConsoleLogger('AakaarRunnerSuggest');

export async function POST(request: Request): Promise<Response> {
  if (!isAuthorized(request.headers.get('authorization'), process.env.EXECUTION_RUNNER_TOKEN)) {
    return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  const parsed = SuggestRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues }, { status: 400 });
  }
  try {
    return Response.json(await suggestEditQuestions(parsed.data.generationId), { status: 200 });
  } catch (err) {
    if (err instanceof NotFoundError) {
      return Response.json({ error: 'NOT_FOUND', message: err.message }, { status: 404 });
    }
    const message = err instanceof Error ? err.message : String(err);
    logger.error('Suggestion request failed', { generationId: parsed.data.generationId, message });
    const status = err instanceof AakaarError ? 502 : 500;
    return Response.json(
      { error: 'SUGGESTIONS_FAILED', message: 'Could not generate suggestions. Try again.' },
      { status }
    );
  }
}
