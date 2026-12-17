import { AakaarBrandMark } from '../AakaarBrandMark';
import { StatusPill } from './StatusPill';
import { disabledButton, primaryButton, secondaryButton } from './styles';

interface Props {
  generationId: string;
  siteName: string;
  versionLabel: string;
  status: string;
  openUrl: string | null;
  archiveUrl: string | null;
}

const linkBase = { minHeight: 40, padding: '8px 14px', fontSize: 13.5 };

export function SiteTopBar({
  generationId,
  siteName,
  versionLabel,
  status,
  openUrl,
  archiveUrl,
}: Props) {
  return (
    <header
      style={{
        borderBottom: '1px solid var(--border-hairline)',
        backgroundColor: 'rgba(250, 250, 252, 0.88)',
        backdropFilter: 'blur(8px)',
        position: 'sticky',
        top: 0,
        zIndex: 10,
      }}
    >
      <div
        className="sw-topbar"
        style={{
          maxWidth: 1240,
          margin: '0 auto',
          padding: '14px 24px',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <AakaarBrandMark compact />
        <span
          aria-hidden="true"
          style={{ width: 1, height: 28, background: 'var(--border-hairline)' }}
        />
        <div
          style={{
            minWidth: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <h1 className="aakaar-display" style={{ margin: 0, fontSize: 22, lineHeight: 1.1 }}>
            {siteName}
          </h1>
          <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{versionLabel}</span>
          <StatusPill status={status} />
        </div>

        <div
          style={{
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {openUrl ? (
            <a
              href={openUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="aakaar-focus-ring"
              style={{ ...secondaryButton, ...linkBase }}
            >
              Open site
              <span className="sw-sr-only"> in a new tab</span>
            </a>
          ) : (
            <span aria-disabled="true" style={{ ...disabledButton, ...linkBase }}>
              Open site
            </span>
          )}
          {archiveUrl ? (
            <a
              href={archiveUrl}
              download
              className="aakaar-focus-ring"
              style={{ ...primaryButton, ...linkBase }}
            >
              Download (.zip)
            </a>
          ) : (
            <span aria-disabled="true" style={{ ...disabledButton, ...linkBase }}>
              Download (.zip)
            </span>
          )}
          <a
            href={`/generations/${generationId}`}
            className="aakaar-focus-ring"
            style={{
              fontSize: 12.5,
              color: 'var(--ink-muted)',
              padding: '8px 6px',
              textDecoration: 'underline',
            }}
          >
            Developer view
          </a>
        </div>
      </div>
    </header>
  );
}
