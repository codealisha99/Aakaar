'use client';

import { useState } from 'react';
import { setCurrentVersion } from '../../lib/site-api';
import { describeSiteError } from '../../lib/site-errors';
import type { VersionsState } from './use-site-versions';
import { VersionRow } from './VersionRow';
import { eyebrow, errorText, noticeText, secondaryButton } from './styles';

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
      <p role="status" style={noticeText}>
        Loading your versions…
      </p>
    );
  }

  if (versions.phase === 'unavailable') {
    return (
      <section aria-labelledby="sw-history-title" style={{ display: 'grid', gap: 10 }}>
        <p style={eyebrow}>History</p>
        <h3 id="sw-history-title" className="aakaar-display" style={{ margin: 0, fontSize: 24 }}>
          Version history will appear here
        </h3>
        <p style={noticeText}>
          Every change you make is kept as a version, so you can compare them and return to any
          ready one.
        </p>
      </section>
    );
  }

  if (versions.phase === 'error') {
    return (
      <div style={{ display: 'grid', gap: 12 }}>
        <p role="alert" style={errorText}>
          {versions.message}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="aakaar-focus-ring"
          style={{ ...secondaryButton, justifySelf: 'start' }}
        >
          Try again
        </button>
      </div>
    );
  }

  const list = [...versions.payload.versions].sort((a, b) => b.version - a.version);

  return (
    <section aria-labelledby="sw-versions-title" style={{ display: 'grid', gap: 12 }}>
      <div>
        <p style={eyebrow}>History</p>
        <h3 id="sw-versions-title" className="aakaar-display" style={{ margin: 0, fontSize: 24 }}>
          {versions.payload.projectName}
        </h3>
      </div>
      {error && (
        <p role="alert" style={errorText}>
          {error}
        </p>
      )}
      <ol
        aria-label="Versions, newest first"
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gap: 10,
        }}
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
