'use client';

import React, { useEffect, useState } from 'react';
import type {
  FileArtifactView,
  GenerationInspectionPayload,
} from '../lib/inspector-types';

interface Props {
  data: GenerationInspectionPayload;
  apiUrl: string;
}

const cardStyle: React.CSSProperties = {
  background: '#1b1e4f',
  // Dark card on the light app theme: set ink explicitly or text inherits the near-black body color.
  color: '#e5e7eb',
  border: '1px solid #2e3275',
  borderRadius: 12,
  padding: 20,
  marginBottom: 20,
};

const badgeStyle = (bg: string, color = '#fff'): React.CSSProperties => ({
  display: 'inline-block',
  padding: '2px 10px',
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  background: bg,
  color,
});

const TERMINAL_STATUSES = new Set(['completed', 'failed']);

export function GenerationInspector({ data: initialData, apiUrl }: Props) {
  const [data, setData] = useState<GenerationInspectionPayload>(initialData);
  const [pollError, setPollError] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState<'100%' | '768px' | '375px'>('100%');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [selectedArtifact, setSelectedArtifact] = useState<FileArtifactView | null>(
    initialData.artifacts.find((a) => a.path.endsWith('index.html')) ?? initialData.artifacts[0] ?? null
  );
  const [artifactContent, setArtifactContent] = useState<string>('');
  const [loadingArtifact, setLoadingArtifact] = useState(false);

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  useEffect(() => {
    if (TERMINAL_STATUSES.has(data.generation.status)) {
      return;
    }
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`${apiUrl}/generations/${data.generation.id}/inspect`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const next: GenerationInspectionPayload = await res.json();
        if (!cancelled) {
          setPollError(null);
          setData(next);
          if (!selectedArtifact && next.artifacts.length > 0) {
            setSelectedArtifact(
              next.artifacts.find((a) => a.path.endsWith('index.html')) ?? next.artifacts[0] ?? null
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          setPollError(err instanceof Error ? err.message : String(err));
        }
      }
    }, 1500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [apiUrl, data.generation.id, data.generation.status, selectedArtifact]);

  useEffect(() => {
    if (!selectedArtifact) {
      setArtifactContent('');
      return;
    }
    if (selectedArtifact.contentType.startsWith('image/')) {
      setArtifactContent('[Binary image artifact — use Download or Preview]');
      return;
    }
    let cancelled = false;
    setLoadingArtifact(true);
    fetch(
      `${apiUrl}/generations/${data.generation.id}/artifact?path=${encodeURIComponent(
        selectedArtifact.path
      )}`
    )
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((text) => {
        if (!cancelled) setArtifactContent(text);
      })
      .catch((err) => {
        if (!cancelled) setArtifactContent(`Unable to load artifact: ${String(err)}`);
      })
      .finally(() => {
        if (!cancelled) setLoadingArtifact(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedArtifact, apiUrl, data.generation.id]);

  const isSimulation = data.executionMode === 'simulation';

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 24px' }}>
      <div style={{ marginBottom: 16 }}>
        <a href="/studio" style={{ color: '#f7b32b', textDecoration: 'none', fontSize: 14 }}>
          ← Back to Generations
        </a>
      </div>

      {/* Overview */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: '0 0 6px', fontSize: 26 }}>
              {data.project?.name ?? data.generation.projectId}
            </h1>
            <div style={{ color: '#a9abcf', fontSize: 13 }}>
              Generation ID: <code>{data.generation.id}</code>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span
              style={badgeStyle(
                data.generation.status === 'completed'
                  ? '#14532d'
                  : data.generation.status === 'failed'
                    ? '#7f1d1d'
                    : '#2f3390'
              )}
            >
              {data.generation.status.toUpperCase()}
            </span>
            <span style={badgeStyle(isSimulation ? '#78350f' : '#065f46')}>
              {isSimulation ? 'SIMULATION (Mocked LLM)' : 'LIVE (OpenRouter)'}
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 12,
            marginTop: 20,
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: '#a9abcf' }}>Duration</div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>{data.totalDurationMs} ms</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#a9abcf' }}>Agent Runs</div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>{data.agentRuns.length}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#a9abcf' }}>Tool Calls</div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>{data.toolInvocations.length}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#a9abcf' }}>Persisted Artifacts</div>
            <div style={{ fontSize: 18, fontWeight: 600 }}>{data.artifacts.length}</div>
          </div>
        </div>
      </section>

      {/* Website Preview (Primary Experience) */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Website Preview</h2>
            {data.previewStatus.available && (
              <span style={badgeStyle(data.previewStatus.mode === 'live_container' ? '#065f46' : '#2f3390')}>
                {data.previewStatus.mode === 'live_container' ? 'LIVE CONTAINER' : 'STATIC ARTIFACT'}
              </span>
            )}
          </div>
          {data.previewStatus.available && data.previewStatus.url && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {(['100%', '768px', '375px'] as const).map((vp) => (
                <button
                  key={vp}
                  type="button"
                  onClick={() => setViewportWidth(vp)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 6,
                    border: '1px solid #3a3f86',
                    background: viewportWidth === vp ? '#f7b32b' : '#13163f',
                    color: viewportWidth === vp ? '#1b1e4f' : '#f2f2f9',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  {vp === '100%' ? 'Desktop' : vp === '768px' ? 'Tablet' : 'Mobile'}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setRefreshNonce((n) => n + 1)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  border: '1px solid #3a3f86',
                  background: '#13163f',
                  color: '#f7b32b',
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                Refresh Preview
              </button>
              <a
                href={data.previewStatus.url}
                target="_blank"
                rel="noreferrer"
                style={{ color: '#f7b32b', fontSize: 13, textDecoration: 'none', marginLeft: 4 }}
              >
                Open in New Tab ↗
              </a>
            </div>
          )}
        </div>

        {pollError && (
          <p style={{ color: '#fcd34d', fontSize: 13 }}>
            Status polling warning: {pollError}
          </p>
        )}

        {data.generation.errorMessage && (
          <div style={{ padding: 12, borderRadius: 8, background: '#450a0a', color: '#fecaca', fontSize: 13, marginBottom: 12 }}>
            {data.generation.errorMessage}
          </div>
        )}

        {data.previewStatus.available && data.previewStatus.url ? (
          <div style={{ display: 'flex', justifyContent: 'center', background: '#13163f', padding: 12, borderRadius: 8 }}>
            <iframe
              key={`${data.previewStatus.url}-${refreshNonce}`}
              src={data.previewStatus.url}
              title="Generated Website Preview"
              sandbox="allow-scripts allow-forms allow-same-origin"
              style={{
                width: viewportWidth,
                maxWidth: '100%',
                height: 560,
                border: '1px solid #2e3275',
                borderRadius: 8,
                background: '#fff',
              }}
            />
          </div>
        ) : !TERMINAL_STATUSES.has(data.generation.status) ? (
          <p style={{ color: '#f7b32b', marginBottom: 0 }}>
            Generating website... current stage: <strong>{data.generation.status.toUpperCase()}</strong>. Preview will appear automatically when ready.
          </p>
        ) : (
          <p style={{ color: '#a9abcf', marginBottom: 0 }}>
            Preview server is currently inactive or stopped.
            {data.previewStatus.lastKnownUrl
              ? ` (Last known URL: ${data.previewStatus.lastKnownUrl} — not reachable)`
              : ''}{' '}
            Persisted source files and artifacts remain inspectable below.
          </p>
        )}
      </section>

      {/* Agent Timeline */}
      <section style={cardStyle}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Agent Timeline</h2>
        {data.agentRuns.length === 0 ? (
          <p style={{ color: '#a9abcf' }}>No agent runs recorded.</p>
        ) : (
          data.agentRuns.map((run) => {
            const linkedTools = data.toolInvocations.filter((t) => t.agentRunId === run.id);
            return (
              <details
                key={run.id}
                style={{
                  background: '#13163f',
                  border: '1px solid #262a66',
                  borderRadius: 8,
                  padding: 12,
                  marginBottom: 10,
                }}
              >
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                  [{run.agentRole.toUpperCase()}] {run.decisionSummary ?? run.status} —{' '}
                  <span style={{ color: '#a9abcf', fontWeight: 400 }}>
                    {run.durationMs ?? 0} ms • {linkedTools.length} tool call(s)
                  </span>
                </summary>
                <div style={{ marginTop: 12, fontSize: 13, color: '#d4d5ec' }}>
                  <div>
                    <strong>Model:</strong> <code>{run.modelId}</code> ({run.executionMode})
                  </div>
                  {run.error && (
                    <div style={{ color: '#fca5a5', marginTop: 6 }}>
                      <strong>Error:</strong> {run.error}
                    </div>
                  )}
                  <div style={{ marginTop: 8 }}>
                    <strong>Input Summary:</strong>
                    <pre style={{ background: '#0e1033', padding: 10, borderRadius: 6, overflowX: 'auto' }}>
                      {JSON.stringify(run.inputSummary ?? {}, null, 2)}
                    </pre>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <strong>Structured Output:</strong>
                    <pre style={{ background: '#0e1033', padding: 10, borderRadius: 6, overflowX: 'auto' }}>
                      {JSON.stringify(run.outputSummary ?? {}, null, 2)}
                    </pre>
                  </div>
                  {linkedTools.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <strong>Tool Invocations:</strong>
                      {linkedTools.map((tc) => (
                        <div
                          key={tc.id}
                          style={{
                            background: '#0e1033',
                            border: '1px solid #262a66',
                            borderRadius: 6,
                            padding: 8,
                            marginTop: 6,
                          }}
                        >
                          <div>
                            <code>{tc.toolName}</code> — <strong>{tc.status}</strong> ({tc.durationMs} ms)
                          </div>
                          <div style={{ color: '#a9abcf', fontSize: 12 }}>
                            Args: <code>{JSON.stringify(tc.inputArguments)}</code>
                          </div>
                          {tc.error && (
                            <div style={{ color: '#fca5a5', fontSize: 12 }}>Error: {tc.error}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            );
          })
        )}
      </section>

      {/* Artifact Explorer */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Artifact Explorer</h2>
          <a
            href={`${apiUrl}/generations/${data.generation.id}/archive`}
            style={{
              background: '#e39a0c',
              color: '#fff',
              padding: '6px 12px',
              borderRadius: 6,
              textDecoration: 'none',
              fontSize: 13,
            }}
          >
            Download Project Archive (.zip)
          </a>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 16 }}>
          <div style={{ borderRight: '1px solid #2e3275', paddingRight: 12 }}>
            {data.artifacts.map((art) => (
              <div
                key={art.id}
                onClick={() => setSelectedArtifact(art)}
                style={{
                  padding: '6px 8px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 13,
                  background: selectedArtifact?.id === art.id ? '#262a66' : 'transparent',
                  marginBottom: 4,
                  wordBreak: 'break-all',
                }}
              >
                <div>{art.path}</div>
                <div style={{ fontSize: 11, color: '#a9abcf' }}>
                  {art.category} • {art.sizeBytes} B
                </div>
              </div>
            ))}
          </div>
          <div>
            {selectedArtifact ? (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13 }}>
                  <code>{selectedArtifact.path}</code>
                  <a
                    href={`${apiUrl}/generations/${data.generation.id}/artifact?path=${encodeURIComponent(
                      selectedArtifact.path
                    )}&download=1`}
                    style={{ color: '#f7b32b' }}
                  >
                    Download File
                  </a>
                </div>
                <pre
                  style={{
                    background: '#0e1033',
                    padding: 12,
                    borderRadius: 8,
                    overflowX: 'auto',
                    maxHeight: 420,
                    fontSize: 12,
                  }}
                >
                  {loadingArtifact ? 'Loading...' : artifactContent}
                </pre>
              </div>
            ) : (
              <p style={{ color: '#a9abcf' }}>No artifacts persisted.</p>
            )}
          </div>
        </div>
      </section>

      {/* QA Results */}
      <section style={cardStyle}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>QA Results</h2>
        {isSimulation && (
          <p style={{ color: '#fcd34d', fontSize: 13 }}>
            Note: In simulation mode, Playwright tool checks run against the real Docker preview when
            invoked, while the final QAReport summary is produced by a deterministic mocked model.
          </p>
        )}
        {data.qaReport ? (
          <div>
            <div>
              <strong>Status:</strong> {data.qaReport.status}
            </div>
            <p>{data.qaReport.summary}</p>
            {data.qaReport.checksRun && data.qaReport.checksRun.length > 0 && (
              <div style={{ fontSize: 13, color: '#d4d5ec', marginBottom: 8 }}>
                <strong>Checks Run:</strong> {data.qaReport.checksRun.join(', ')}
              </div>
            )}
            {data.qaReport.issues.length > 0 && (
              <ul>
                {data.qaReport.issues.map((iss, idx) => (
                  <li key={idx}>
                    <strong>[{iss.severity}]</strong> ({iss.category} on {iss.affected_page}):{' '}
                    {iss.description} — <em>Fix: {iss.suggested_fix}</em>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p style={{ color: '#a9abcf', marginBottom: 0 }}>No QA report recorded.</p>
        )}
      </section>
    </div>
  );
}
