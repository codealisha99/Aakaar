'use client';

import { useState } from 'react';
import { setCurrentVersion } from '../../lib/site-api';
import { describeSiteError } from '../../lib/site-errors';
import type { VersionsState } from './use-site-versions';
import { VersionRow } from './VersionRow';
import { button, cx, display, errorText, eyebrow, noticeText } from '../ui';

interface Props {
  generationId: string;
  projectId: string | null;
  versions: VersionsState;
  onRetry: () => void;
  onRestored: () => void;
}

export function VersionsPanel({ generationId, projectId, versions, onRetry, onRestored }: Props) {
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const restore = async (targetId: string) => {
    if (!projectId) return;
    setRestoringId(targetId);
    setError(null);
    try {
      await setCurrentVersion(projectId, targetId);
      onRestored();
    } catch (err) {
      setError(describeSiteError(err, 'restore'));
    } finally {
      setRestoringId(null);
    }
  };

  if (versions.phase === 'loading') {
    return (
      <p role="status" className={noticeText}>
        Loading your versions…
      </p>
    );
  }

  if (versions.phase === 'unavailable') {
    return (
      <section aria-labelledby="sw-history-title" className="grid gap-2.5">
        <p className={eyebrow}>History</p>
        <h3 id="sw-history-title" className={cx(display, 'text-2xl')}>
          Version history will appear here
        </h3>
        <p className={noticeText}>
          Every change you make is kept as a version, so you can compare them and return to any
          ready one.
        </p>
      </section>
    );
  }

  if (versions.phase === 'error') {
    return (
      <div className="grid gap-3">
        <p role="alert" className={errorText}>
          {versions.message}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className={cx(button('ghost', 'sm'), 'justify-self-start')}
        >
          Try again
        </button>
      </div>
    );
  }

  const list = [...versions.payload.versions].sort((a, b) => b.version - a.version);

  return (
    <section aria-labelledby="sw-versions-title" className="grid gap-3">
      <div>
        <p className={eyebrow}>History</p>
        <h3 id="sw-versions-title" className={cx(display, 'text-2xl')}>
          {versions.payload.projectName}
        </h3>
      </div>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
      <ol
        aria-label="Versions, newest first"
        className="m-0 grid list-none gap-2.5 p-0"
      >
        {list.map((version) => (
          <VersionRow
            key={version.generationId}
            version={version}
            viewing={version.generationId === generationId}
            restoring={restoringId === version.generationId}
            onRestore={restore}
          />
        ))}
      </ol>
    </section>
  );
}
