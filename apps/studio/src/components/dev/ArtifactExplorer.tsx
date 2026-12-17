'use client';

import { useEffect, useMemo, useState } from 'react';
import type { FileArtifactView } from '../../lib/inspector-types';
import { Panel } from './bits';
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
        <a href={`${apiUrl}/generations/${generationId}/archive`} className="dv-btn dv-btn--sm">
          Download project (.zip)
        </a>
      }
    >
      {artifacts.length === 0 ? (
        <div className="dv-empty">
          <p>No artifacts persisted yet.</p>
        </div>
      ) : (
        <div className="dv-files">
          <div className="dv-files-list">
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={`Filter ${artifacts.length} files`}
              aria-label="Filter files"
              className="dv-search"
            />
            <ul>
              {visible.map((a) => (
                <li key={a.id}>
                  <button type="button" aria-pressed={selected?.id === a.id} onClick={() => setSelectedId(a.id)}>
                    <span className="dv-file-path">{a.path}</span>
                    <span className="dv-file-meta">
                      {a.category} · {formatBytes(a.sizeBytes)}
                    </span>
                  </button>
                </li>
              ))}
              {visible.length === 0 && <li className="dv-file-none">No files match &ldquo;{filter}&rdquo;</li>}
            </ul>
          </div>
          {selected && (
            <div className="dv-viewer">
              <div className="dv-viewer-head">
                <code>{selected.path}</code>
                <span>by {selected.createdByAgent}</span>
                <a href={`${fileUrl(selected.path)}&download=1`}>Download</a>
              </div>
              {selected.contentType.startsWith('image/') ? (
                <div className="dv-viewer-img">
                  {/* eslint-disable-next-line @next/next/no-img-element -- arbitrary API-hosted artifact */}
                  <img src={fileUrl(selected.path)} alt={selected.path} />
                </div>
              ) : loading ? (
                <div className="dv-empty dv-empty--busy">
                  <span className="dv-spinner" aria-hidden="true" />
                  <p>Loading {selected.path}…</p>
                </div>
              ) : (
                <pre className="dv-code dv-code--lines">
                  {lines.map((line, i) => (
                    <span key={i}>
                      <i aria-hidden="true">{i + 1}</i>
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
