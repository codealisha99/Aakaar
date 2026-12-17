import { waitUntil } from '@vercel/functions';
import { isAuthorized, runGeneration, RunRequestSchema } from '../src/run-generation.js';

export async function POST(request: Request): Promise<Response> {
  if (!isAuthorized(request.headers.get('authorization'), process.env.EXECUTION_RUNNER_TOKEN)) {
    return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  }
  const parsed = RunRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: 'VALIDATION_ERROR', issues: parsed.error.issues }, { status: 400 });
  }
  // Respond immediately; the function keeps running (up to maxDuration) to finish the generation.
  waitUntil(runGeneration(parsed.data));
  return Response.json({ accepted: true, generationId: parsed.data.generationId }, { status: 202 });
}

export function GET(): Response {
  return Response.json({ status: 'ok', service: 'aakaar-runner' });
}
