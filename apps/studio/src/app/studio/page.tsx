import { fetchGenerationsList, type GenerationListItem } from '../../lib/inspector-types';
import { PromptSubmissionForm } from '../../components/PromptSubmissionForm';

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
    <div style={{ minHeight: '100vh', background: '#0b0d12', color: '#f4f6fb' }}>
      <main style={{ maxWidth: 920, margin: '0 auto', padding: '48px 24px', lineHeight: 1.6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h1 style={{ fontSize: 32, margin: 0 }}>Aakaar Studio</h1>
          <a href="/" style={{ color: '#93c5fd', fontSize: 14, textDecoration: 'none' }}>
            ← Customer Discovery View
          </a>
        </div>
        <p style={{ color: '#9ca3af', marginBottom: 32 }}>
          Agentic AI Foundation, Tool Registry, Artifact Persistence &amp; Generation Inspector
        </p>

        <PromptSubmissionForm apiUrl={apiUrl} />

        <section
          style={{
            background: '#131722',
            border: '1px solid #242b3d',
            borderRadius: 12,
            padding: 24,
            marginBottom: 24,
          }}
        >
          <h2 style={{ fontSize: 18, marginTop: 0 }}>Recent Generations</h2>
          {apiError ? (
            <p style={{ color: '#fcd34d', marginBottom: 0 }}>
              API not reachable at <code>{apiUrl}</code> ({apiError}). Start it with{' '}
              <code>pnpm dev:api</code>.
            </p>
          ) : generations.length === 0 ? (
            <p style={{ color: '#9ca3af', marginBottom: 0 }}>
              No generations recorded yet. Run <code>pnpm example:bakery</code> to create one.
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {generations.map((gen) => (
                <div
                  key={gen.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: 14,
                    borderRadius: 8,
                    background: '#0e111a',
                    border: '1px solid #1f2638',
                    color: '#f4f6fb',
                  }}
                >
                  <a href={`/sites/${gen.id}`} style={{ color: '#f4f6fb', textDecoration: 'none' }}>
                    <div style={{ fontWeight: 600 }}>{gen.projectName}</div>
                    <div style={{ fontSize: 12, color: '#9ca3af' }}>
                      <code>{gen.id}</code> • {gen.agentRunCount} agent runs •{' '}
                      {gen.executionMode.toUpperCase()}
                    </div>
                  </a>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <a href={`/generations/${gen.id}`} style={{ fontSize: 12, color: '#93c5fd' }}>
                      Developer view
                    </a>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      padding: '2px 10px',
                      borderRadius: 999,
                      background:
                        gen.status === 'completed'
                          ? '#14532d'
                          : gen.status === 'failed'
                            ? '#7f1d1d'
                            : '#1e3a8a',
                    }}
                  >
                    {gen.status}
                  </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
