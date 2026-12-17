'use client';

import { useState } from 'react';
import type { GenerationInspectionPayload } from '../../lib/inspector-types';
import { Panel, Tag } from './bits';
import { humanize } from './format';

const VIEWPORTS = [
  { id: 'desktop', label: 'Desktop', width: '100%' },
  { id: 'tablet', label: 'Tablet', width: '768px' },
  { id: 'mobile', label: 'Mobile', width: '375px' },
] as const;

interface Props {
  data: GenerationInspectionPayload;
  running: boolean;
}

export function InspectorPreview({ data, running }: Props) {
  const [viewport, setViewport] = useState<(typeof VIEWPORTS)[number]['id']>('desktop');
  const [nonce, setNonce] = useState(0);
  const { previewStatus } = data;
  const url = previewStatus.available ? previewStatus.url : undefined;
  const width = VIEWPORTS.find((v) => v.id === viewport)?.width ?? '100%';

  return (
    <Panel
      title="Website preview"
      id="preview"
      actions={
        url && (
          <>
            <Tag tone={previewStatus.mode === 'live_container' ? 'cool' : 'plain'}>
              {previewStatus.mode === 'live_container' ? 'Live container' : 'Static artifact'}
            </Tag>
            <div className="dv-seg" role="group" aria-label="Preview width">
              {VIEWPORTS.map((v) => (
                <button key={v.id} type="button" aria-pressed={viewport === v.id} onClick={() => setViewport(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
            <button type="button" className="dv-btn dv-btn--ghost dv-btn--sm" onClick={() => setNonce((n) => n + 1)}>
              Reload
            </button>
            <a href={url} target="_blank" rel="noreferrer" className="dv-btn dv-btn--ghost dv-btn--sm">
              Open in new tab
            </a>
          </>
        )
      }
    >
      {url ? (
        <div className="dv-stage">
          <iframe
            key={`${url}-${nonce}`}
            src={url}
            title="Generated website preview"
            sandbox="allow-scripts allow-forms allow-same-origin"
            style={{ width }}
          />
        </div>
      ) : running ? (
        <div className="dv-empty dv-empty--busy">
          <span className="dv-spinner" aria-hidden="true" />
          <p>
            Current stage: <strong>{humanize(data.generation.status)}</strong>. The preview appears here as soon as it&rsquo;s ready.
          </p>
        </div>
      ) : (
        <div className="dv-empty">
          <p>
            The preview server is stopped.
            {previewStatus.lastKnownUrl && (
              <>
                {' '}Last known URL: <code>{previewStatus.lastKnownUrl}</code> (not reachable).
              </>
            )}{' '}
            The source files and artifacts below are still inspectable.
          </p>
        </div>
      )}
    </Panel>
  );
}
