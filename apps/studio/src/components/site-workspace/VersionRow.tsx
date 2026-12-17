import { formatRelativeTime, truncateText } from '../../lib/site-format';
import type { SiteVersion } from '../../lib/site-api';
import { statusLabel } from '../../lib/site-progress';
import { button, cx } from '../ui';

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
    <li className={cx('grid gap-2 rounded-md border bg-ivory p-3.5', viewing ? 'border-olive' : 'border-line')}>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-[14.5px]">Version {version.version}</strong>
        {version.isCurrent && (
          <span className="rounded-full bg-olive px-[9px] py-0.5 text-[11.5px] font-semibold text-white">Current</span>
        )}
        <span className="text-[12.5px] text-ink-2">{ready ? 'Ready' : statusLabel(version.status)}</span>
        <span className="ml-auto text-[12.5px] text-ink-muted">
          {formatRelativeTime(version.createdAt)}
        </span>
      </div>

      <p
        title={version.revisionRequest ?? undefined}
        className="m-0 text-[13px] leading-normal text-ink-2"
      >
        {request}
      </p>

      <div className="flex flex-wrap gap-2">
        <a
          href={`/sites/${version.generationId}`}
          aria-current={viewing ? 'page' : undefined}
          className={button('ghost', 'sm')}
        >
          View<span className="sr-only"> version {version.version}</span>
        </a>
        {canRestore && (
          <button
            type="button"
            onClick={() => onRestore(version.generationId)}
            disabled={restoring}
            className={button('ghost', 'sm')}
          >
            {restoring ? 'Restoring…' : 'Restore'}
            <span className="sr-only"> version {version.version}</span>
          </button>
        )}
      </div>
    </li>
  );
}
