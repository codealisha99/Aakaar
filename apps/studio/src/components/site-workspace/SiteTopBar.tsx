import Link from 'next/link';
import { useHasSession } from '../../lib/account';
import { AakaarBrandMark } from '../AakaarBrandMark';
import { StatusPill } from './StatusPill';
import { button, cx, display, focusRing } from '../ui';

interface Props {
  generationId: string;
  siteName: string;
  versionLabel: string;
  status: string;
  openUrl: string | null;
  archiveUrl: string | null;
}

// Disabled links can't take the `disabled` attribute, so they borrow the disabled look directly.
const unavailable = 'cursor-not-allowed opacity-55';

export function SiteTopBar({
  generationId,
  siteName,
  versionLabel,
  status,
  openUrl,
  archiveUrl,
}: Props) {
  const hasSession = useHasSession();
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-ivory/88 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-3.5 px-4 py-3 sm:px-6 sm:py-3.5">
        <AakaarBrandMark compact />
        <span aria-hidden="true" className="h-7 w-px bg-line" />
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 className={cx(display, 'm-0 text-[22px] leading-[1.1]')}>{siteName}</h1>
          <span className="text-[13px] text-ink-2">{versionLabel}</span>
          <StatusPill status={status} />
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {hasSession && (
            <Link href="/dashboard" className={button('text', 'sm')}>
              My websites
            </Link>
          )}
          {openUrl ? (
            <a href={openUrl} target="_blank" rel="noopener noreferrer" className={button('ghost', 'sm')}>
              Open site
              <span className="sr-only"> in a new tab</span>
            </a>
          ) : (
            <span aria-disabled="true" className={cx(button('ghost', 'sm'), unavailable)}>
              Open site
            </span>
          )}
          {archiveUrl ? (
            <a href={archiveUrl} download className={button('olive', 'sm')}>
              Download (.zip)
            </a>
          ) : (
            <span aria-disabled="true" className={cx(button('olive', 'sm'), unavailable)}>
              Download (.zip)
            </span>
          )}
          <a
            href={`/generations/${generationId}`}
            className={cx('px-1.5 py-2 text-[12.5px] text-ink-muted underline', focusRing)}
          >
            Developer view
          </a>
        </div>
      </div>
    </header>
  );
}
