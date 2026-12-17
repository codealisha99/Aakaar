import { formatRelativeTime, truncateText } from '../../lib/site-format';
import type { SiteVersion } from '../../lib/site-api';
import { statusLabel } from '../../lib/site-progress';
import { disabledButton, secondaryButton } from './styles';

interface Props {
  version: SiteVersion;
  viewing: boolean;
  restoring: boolean;
  onRestore: (generationId: string) => void;
}

export function VersionRow({ version, viewing, restoring, onRestore }: Props) {
  const ready = version.status === 'completed';
  const canRestore = ready && !version.isCurrent;
  const request = version.revisionRequest ? truncateText(version.revisionRequest) : 'Initial build';

  return (
    <li
      style={{
        padding: 14,
        borderRadius: 'var(--radius-md)',
        border: `1px solid ${viewing ? 'var(--accent-olive)' : 'var(--border-hairline)'}`,
        backgroundColor: 'var(--bg-ivory)',
        display: 'grid',
        gap: 8,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <strong style={{ fontSize: 14.5 }}>Version {version.version}</strong>
        {version.isCurrent && (
          <span
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              padding: '2px 9px',
              borderRadius: 999,
              backgroundColor: 'var(--accent-olive)',
              color: '#FAF9F6',
            }}
          >
            Current
          </span>
        )}
        <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          {ready ? 'Ready' : statusLabel(version.status)}
        </span>
        <span
          style={{
            marginLeft: 'auto',
            fontSize: 12.5,
            color: 'var(--ink-muted)',
          }}
        >
          {formatRelativeTime(version.createdAt)}
        </span>
      </div>

      <p
        title={version.revisionRequest ?? undefined}
        style={{
          margin: 0,
          fontSize: 13,
          lineHeight: 1.5,
          color: 'var(--ink-secondary)',
        }}
      >
        {request}
      </p>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <a
          href={`/sites/${version.generationId}`}
          aria-current={viewing ? 'page' : undefined}
          className="aakaar-focus-ring"
          style={{
            ...secondaryButton,
            minHeight: 36,
            padding: '6px 12px',
            fontSize: 13,
          }}
        >
          View<span className="sw-sr-only"> version {version.version}</span>
        </a>
        {canRestore && (
          <button
            type="button"
            onClick={() => onRestore(version.generationId)}
            disabled={restoring}
            className="aakaar-focus-ring"
            style={{
              ...(restoring ? disabledButton : secondaryButton),
              minHeight: 36,
              padding: '6px 12px',
              fontSize: 13,
            }}
          >
            {restoring ? 'Restoring…' : 'Restore'}
            <span className="sw-sr-only"> version {version.version}</span>
          </button>
        )}
      </div>
    </li>
  );
}
