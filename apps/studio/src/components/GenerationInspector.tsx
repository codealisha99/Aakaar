'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { GenerationInspectionPayload } from '../lib/inspector-types';
import { AgentTimeline } from './dev/AgentTimeline';
import { ArtifactExplorer } from './dev/ArtifactExplorer';
import { CopyButton, Stats, StatusPill, Tag } from './dev/bits';
import { callout, dvButton, h1, tab, tabIdle } from './dev/classes';
import { formatDuration, formatRelative } from './dev/format';
import { InspectorPreview } from './dev/InspectorPreview';
import { QaPanel } from './dev/QaPanel';
import { cx } from './ui';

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
      <nav className="mb-3.5 flex gap-2 text-[13.5px] text-dv-muted" aria-label="Breadcrumb">
        <Link href="/studio" className="hover:text-marigold">Generations</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{name}</span>
      </nav>

      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={h1}>{name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-dv-muted">
            <StatusPill status={generation.status} live />
            <Tag tone={isSimulation ? 'warm' : 'cool'}>{isSimulation ? 'Simulation (mocked LLM)' : 'Live (OpenRouter)'}</Tag>
            <code>{generation.id}</code>
            <CopyButton text={generation.id} label="Copy ID" />
            <span>Started {formatRelative(generation.createdAt)}</span>
            {running && (
              <span
                className={cx(
                  'inline-flex items-center gap-1.5 before:size-1.5 before:animate-live before:rounded-full before:bg-current before:content-[""]',
                  pollError ? 'text-marigold' : 'text-dv-ok',
                )}
              >
                {pollError ? `Updates paused: ${pollError}` : 'Updating live'}
              </span>
            )}
          </div>
        </div>
        <Link href={`/sites/${generation.id}`} className={dvButton('primary')}>
          Open customer view
        </Link>
      </header>

      {generation.errorMessage && (
        <div className={callout} role="alert">
          <strong>Generation failed</strong>
          <p>{generation.errorMessage}</p>
        </div>
      )}

      <Stats stats={stats} />

      <nav
        className="sticky top-[57px] z-20 mb-5 flex w-fit gap-1 rounded-[12px] border border-dv-line bg-dv-panel/90 p-1 backdrop-blur-[10px] max-[760px]:top-[53px] max-[760px]:max-w-full max-[760px]:overflow-x-auto"
        aria-label="Sections"
      >
        {SECTIONS.map((s) => (
          <a key={s.href} href={s.href} className={cx(tab, 'px-3 py-1.5 text-[13px]', tabIdle)}>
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
