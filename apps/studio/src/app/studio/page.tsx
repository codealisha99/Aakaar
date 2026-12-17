import { Command, Panel } from '../../components/dev/bits';
import { DevShell } from '../../components/dev/DevShell';
import { GenerationsList, GenerationsSummary } from '../../components/dev/GenerationsList';
import { PromptSubmissionForm } from '../../components/PromptSubmissionForm';
import { fetchGenerationsList, type GenerationListItem } from '../../lib/inspector-types';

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
      <div className="dv-pagehead">
        <div>
          <h1>Generations</h1>
          <p>Every website the agents have built: open the customer view, or inspect the agents, tools, artifacts and QA behind it.</p>
        </div>
      </div>

      <div className="dv-studio">
        <div className="dv-studio-main">
          {apiError ? (
            <div className="dv-callout" data-tone="bad" role="alert">
              <strong>The API isn&rsquo;t reachable at {apiUrl}.</strong>
              <p>{apiError}. Start it, then refresh this page.</p>
              <Command cmd="pnpm dev:api" />
            </div>
          ) : (
            <>
              <GenerationsSummary generations={generations} />
              <Panel title="Recent generations" id="recent">
                {generations.length === 0 ? (
                  <div className="dv-empty">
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
        <aside className="dv-studio-side">
          <PromptSubmissionForm apiUrl={apiUrl} />
        </aside>
      </div>
    </DevShell>
  );
}
