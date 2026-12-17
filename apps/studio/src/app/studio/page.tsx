import type { Metadata } from 'next';
import { Command, Panel } from '../../components/dev/bits';
import { callout, empty, h1 } from '../../components/dev/classes';
import { DevShell } from '../../components/dev/DevShell';
import { GenerationsList, GenerationsSummary } from '../../components/dev/GenerationsList';
import { PromptSubmissionForm } from '../../components/PromptSubmissionForm';
import { fetchGenerationsList, type GenerationListItem } from '../../lib/inspector-types';

export const metadata: Metadata = { title: 'Generations — Aakaar developer console' };

export const dynamic = 'force-dynamic';

export default async function StudioPage() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';
  let generations: GenerationListItem[] = [];
  let apiError: string | null = null;

  try {
    generations = await fetchGenerationsList(apiUrl);
  } catch (err) {
    apiError = err instanceof Error ? err.message : String(err);
  }

  return (
    <DevShell apiUrl={apiUrl} apiReachable={apiError === null}>
      <div className="mb-7">
        <div>
          <h1 className={h1}>Generations</h1>
          <p className="mt-2.5 max-w-[64ch] text-dv-muted">Every website the agents have built: open the customer view, or inspect the agents, tools, artifacts and QA behind it.</p>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_400px] items-start gap-6 max-[1100px]:grid-cols-1">
        <div className="min-w-0">
          {apiError ? (
            <div className={callout} role="alert">
              <strong>The API isn&rsquo;t reachable at {apiUrl}.</strong>
              <p>{apiError}. Start it, then refresh this page.</p>
              <Command cmd="pnpm dev:api" />
            </div>
          ) : (
            <>
              <GenerationsSummary generations={generations} />
              <Panel title="Recent generations" id="recent">
                {generations.length === 0 ? (
                  <div className={empty}>
                    <p>No generations yet. Start one with the form, or seed the bakery example:</p>
                    <Command cmd="pnpm example:bakery" />
                  </div>
                ) : (
                  <GenerationsList generations={generations} />
                )}
              </Panel>
            </>
          )}
        </div>
        <aside className="sticky top-20 max-[1100px]:static">
          <PromptSubmissionForm apiUrl={apiUrl} />
        </aside>
      </div>
    </DevShell>
  );
}
