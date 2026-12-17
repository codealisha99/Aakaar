'use client';

import { useEffect, useMemo, useState } from 'react';
import type { FileArtifactView } from '../../lib/inspector-types';
import { cx } from '../ui';
import { Panel } from './bits';
import { codeBlock, dvButton, dvInput, empty, emptyBusy, spinner } from './classes';
import { formatBytes } from './format';

interface Props {
  artifacts: FileArtifactView[];
  apiUrl: string;
  generationId: string;
}

const pickDefault = (list: FileArtifactView[]) => list.find((a) => a.path.endsWith('index.html')) ?? list[0] ?? null;

export function ArtifactExplorer({ artifacts, apiUrl, generationId }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);

  // Falls back to index.html (or the first file) until the user picks one, including while polling adds files.
  const selected = artifacts.find((a) => a.id === selectedId) ?? pickDefault(artifacts);
  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? artifacts.filter((a) => a.path.toLowerCase().includes(q)) : artifacts;
  }, [artifacts, filter]);
  const fileUrl = (path: string) => `${apiUrl}/generations/${generationId}/artifact?path=${encodeURIComponent(path)}`;

  useEffect(() => {
    if (!selected) {
      setContent('');
      return;
    }
    if (selected.contentType.startsWith('image/')) {
      setContent('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(fileUrl(selected.path))
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((text) => !cancelled && setContent(text))
      .catch((err) => !cancelled && setContent(`Unable to load this file: ${String(err)}`))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when the file changes
  }, [selected?.id, apiUrl, generationId]);

  const lines = content.split('\n');

  return (
    <Panel
      title="Artifacts"
      id="artifacts"
      actions={
        <a href={`${apiUrl}/generations/${generationId}/archive`} className={dvButton('default', 'sm')}>
          Download project (.zip)
        </a>
      }
    >
      {artifacts.length === 0 ? (
        <div className={empty}>
          <p>No artifacts persisted yet.</p>
        </div>
      ) : (
        <div className="grid min-h-[420px] grid-cols-[300px_minmax(0,1fr)] gap-4 max-[760px]:grid-cols-1">
          <div className="flex min-w-0 flex-col gap-2">
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Filter ${artifacts.length} files`}
              aria-label="Filter files"
              className={dvInput()}
            />
            <ul className="max-h-[520px] overflow-y-auto">
              {visible.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    aria-pressed={selected?.id === a.id}
                    onClick={() => setSelectedId(a.id)}
                    className={cx(
                      'block w-full rounded-[8px] px-2.5 py-[7px] text-left transition-colors duration-150',
                      selected?.id === a.id ? 'bg-marigold/12 shadow-[inset_2px_0_0_var(--color-marigold)]' : 'hover:bg-dv-raised',
                    )}
                  >
                    <span className="block font-mono text-[12.5px] [overflow-wrap:anywhere]">{a.path}</span>
                    <span className="text-[11.5px] text-dv-muted">
                      {a.category} · {formatBytes(a.sizeBytes)}
                    </span>
                  </button>
                </li>
              ))}
              {visible.length === 0 && <li className="p-2.5 text-[13px] text-dv-muted">No files match &ldquo;{filter}&rdquo;</li>}
            </ul>
          </div>
          {selected && (
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-baseline gap-3 text-[13px]">
                <code>{selected.path}</code>
                <span className="text-dv-muted">by {selected.createdByAgent}</span>
                <a href={`${fileUrl(selected.path)}&download=1`} className="ml-auto text-marigold underline">Download</a>
              </div>
              {selected.contentType.startsWith('image/') ? (
                <div className="grid place-items-center rounded-md bg-dv-sunk p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary API-hosted artifact */}
                  <img src={fileUrl(selected.path)} alt={selected.path} className="max-h-[520px] max-w-full" />
                </div>
              ) : loading ? (
                <div className={emptyBusy}>
                  <span className={spinner} aria-hidden="true" />
                  <p>Loading {selected.path}…</p>
                </div>
              ) : (
                <pre className={cx(codeBlock, 'max-h-[560px] flex-1')}>
                  {lines.map((line, i) => (
                    <span key={i} className="block whitespace-pre">
                      <i aria-hidden="true" className="mr-[1em] inline-block w-[3.2em] select-none text-right not-italic text-[#555a94]">{i + 1}</i>
                      {line || ' '}
                      {'\n'}
                    </span>
                  ))}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
