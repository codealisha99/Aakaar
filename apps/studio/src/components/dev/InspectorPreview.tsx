'use client';

import { useState } from 'react';
import type { GenerationInspectionPayload } from '../../lib/inspector-types';
import { cx } from '../ui';
import { Panel, Tag } from './bits';
import { dvButton, empty, emptyBusy, spinner, tab, tabIdle } from './classes';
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
            <div className="flex rounded-md border border-dv-line bg-dv-sunk p-[3px]" role="group" aria-label="Preview width">
              {VIEWPORTS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={viewport === v.id}
                  onClick={() => setViewport(v.id)}
                  className={cx(tab, 'px-2.5 py-1 text-[12.5px]', viewport === v.id ? 'bg-marigold text-ink' : tabIdle)}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <button type="button" className={dvButton('ghost', 'sm')} onClick={() => setNonce((n) => n + 1)}>
              Reload
            </button>
            <a href={url} target="_blank" rel="noreferrer" className={dvButton('ghost', 'sm')}>
              Open in new tab
            </a>
          </>
        )
      }
    >
      {url ? (
        <div className="flex justify-center rounded-[12px] bg-dv-sunk bg-[radial-gradient(rgb(255_255_255/0.06)_1px,transparent_1px)] bg-[length:16px_16px] p-4 max-[760px]:p-2">
          <iframe
            key={`${url}-${nonce}`}
            src={url}
            title="Generated website preview"
            sandbox="allow-scripts allow-forms allow-same-origin"
            className="h-[600px] max-w-full rounded-md border-0 bg-white shadow-[0_30px_60px_-30px_rgb(0_0_0/0.7)] transition-[width] duration-[450ms] ease-out max-[760px]:h-[480px]"
            style={{ width }}
          />
        </div>
      ) : running ? (
        <div className={emptyBusy}>
          <span className={spinner} aria-hidden="true" />
          <p>
            Current stage: <strong>{humanize(data.generation.status)}</strong>. The preview appears here as soon as it&rsquo;s ready.
          </p>
        </div>
      ) : (
        <div className={empty}>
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
