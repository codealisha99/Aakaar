'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { GenerationInspectionPayload } from '../lib/inspector-types';
import { AgentTimeline } from './dev/AgentTimeline';
import { ArtifactExplorer } from './dev/ArtifactExplorer';
import { CopyButton, StatusPill, Tag } from './dev/bits';
import { formatDuration, formatRelative } from './dev/format';
import { InspectorPreview } from './dev/InspectorPreview';
import { QaPanel } from './dev/QaPanel';
import './dev/inspector.css';

interface Props {
  data: GenerationInspectionPayload;
  apiUrl: string;
}

const TERMINAL_STATUSES = new Set(['completed', 'failed']);
const POLL_MS = 1500;
const SECTIONS = [
  { href: '#preview', label: 'Preview' },
  { href: '#timeline', label: 'Timeline' },
  { href: '#artifacts', label: 'Artifacts' },
  { href: '#qa', label: 'QA' },
] as const;

export function GenerationInspector({ data: initialData, apiUrl }: Props) {
  const [data, setData] = useState<GenerationInspectionPayload>(initialData);
  const [pollError, setPollError] = useState<string | null>(null);
  const running = !TERMINAL_STATUSES.has(data.generation.status);

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`${apiUrl}/generations/${data.generation.id}/inspect`, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const next: GenerationInspectionPayload = await res.json();
        if (!cancelled) {
          setPollError(null);
          setData(next);
        }
      } catch (err) {
        if (!cancelled) setPollError(err instanceof Error ? err.message : String(err));
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [apiUrl, data.generation.id, running]);

  const { generation } = data;
  const name = data.project?.name ?? generation.projectId;
  const isSimulation = data.executionMode === 'simulation';
  const stats = [
    { label: 'Duration', value: formatDuration(data.totalDurationMs) },
    { label: 'Agent runs', value: data.agentRuns.length },
    { label: 'Tool calls', value: data.toolInvocations.length },
    { label: 'Artifacts', value: data.artifacts.length },
    { label: 'Repairs', value: `${generation.repairAttempts} / ${generation.maxRepairAttempts}` },
  ];

  return (
    <>
      <nav className="dv-crumbs" aria-label="Breadcrumb">
        <Link href="/studio">Generations</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{name}</span>
      </nav>

      <header className="dv-inspect-head">
        <div>
          <h1>{name}</h1>
          <div className="dv-inspect-meta">
            <StatusPill status={generation.status} live />
            <Tag tone={isSimulation ? 'warm' : 'cool'}>{isSimulation ? 'Simulation (mocked LLM)' : 'Live (OpenRouter)'}</Tag>
            <code>{generation.id}</code>
            <CopyButton text={generation.id} label="Copy ID" />
            <span>Started {formatRelative(generation.createdAt)}</span>
            {running && (
              <span className="dv-polling" data-state={pollError ? 'warn' : 'ok'}>
                {pollError ? `Updates paused: ${pollError}` : 'Updating live'}
              </span>
            )}
          </div>
        </div>
        <Link href={`/sites/${generation.id}`} className="dv-btn dv-btn--primary">
          Open customer view
        </Link>
      </header>

      {generation.errorMessage && (
        <div className="dv-callout" data-tone="bad" role="alert">
          <strong>Generation failed</strong>
          <p>{generation.errorMessage}</p>
        </div>
      )}

      <dl className="dv-stats dv-stats--5">
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{s.value}</dd>
          </div>
        ))}
      </dl>

      <nav className="dv-sections" aria-label="Sections">
        {SECTIONS.map((s) => (
          <a key={s.href} href={s.href}>
            {s.label}
          </a>
        ))}
      </nav>

      <InspectorPreview data={data} running={running} />
      <AgentTimeline runs={data.agentRuns} tools={data.toolInvocations} transitions={data.workflowTransitions} />
      <ArtifactExplorer artifacts={data.artifacts} apiUrl={apiUrl} generationId={generation.id} />
      <QaPanel report={data.qaReport} isSimulation={isSimulation} />
    </>
  );
}
