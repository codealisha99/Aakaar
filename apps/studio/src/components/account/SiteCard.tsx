'use client';

import Link from 'next/link';
import type { DashboardSite } from '../../lib/account';
import { previewUrlFor } from '../../lib/site-api';
import { useElementWidth } from '../site-workspace/use-element-width';
import { button, cx } from '../ui';

const PREVIEW_WIDTH = 1280;

const STATUS = {
  ready: { label: 'Live and ready', tone: 'text-success', dot: '' },
  // Darker than marigold-deep so the label passes WCAG AA on ivory.
  building: { label: 'Being built right now', tone: 'text-[#8a5a00]', dot: 'animate-blink' },
  failed: { label: 'The last build didn’t finish', tone: 'text-danger', dot: '' },
} as const;

const WINDOW = 'relative aspect-[16/10] overflow-hidden rounded-lg border border-line bg-surface shadow-soft';
const WINDOW_NOTE = 'absolute inset-0 grid place-content-center gap-2 p-6 text-center text-[14.5px] text-ink-2';
// Slow marigold hazard stripes: "work in progress" without a spinner.
const BUILDING_STRIPES =
  'bg-[repeating-linear-gradient(-45deg,var(--color-surface)_0_14px,rgb(247_179_43/0.14)_14px_28px)]';

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
function updatedAgo(iso: string): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (minutes > -60) return ago.format(minutes, 'minute');
  if (minutes > -60 * 24) return ago.format(Math.round(minutes / 60), 'hour');
  return ago.format(Math.round(minutes / (60 * 24)), 'day');
}

function SitePreview({ site }: { site: DashboardSite }) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const liveId = site.liveGenerationId;

  if (site.state === 'building' && !liveId) {
    return (
      <div className={cx(WINDOW, BUILDING_STRIPES)}>
        <div className={WINDOW_NOTE}>
          <strong className="text-base text-ink">Aakaar is building this website</strong>
          It usually takes a few minutes. You can leave this page.
        </div>
      </div>
    );
  }
  if (!liveId) {
    return (
      <div className={WINDOW}>
        <div className={WINDOW_NOTE}>
          <strong className="text-base text-ink">Nothing to show yet</strong>
          Open it to start the build again.
        </div>
      </div>
    );
  }
  return (
    <div className={WINDOW} ref={ref}>
      {width > 0 && (
        <iframe
          src={previewUrlFor(liveId)}
          title={`Preview of ${site.name}`}
          loading="lazy"
          tabIndex={-1}
          sandbox="allow-scripts allow-same-origin"
          className="pointer-events-none absolute top-0 left-0 h-[800px] w-[1280px] origin-top-left border-0"
          style={{ transform: `scale(${width / PREVIEW_WIDTH})` }}
        />
      )}
    </div>
  );
}

export function SiteCard({ site }: { site: DashboardSite }) {
  const versions = site.versions === 0 ? null : site.versions === 1 ? '1 version' : `${site.versions} versions`;
  const status = STATUS[site.state];
  return (
    <li className="flex flex-col">
      <SitePreview key={site.liveGenerationId ?? site.state} site={site} />
      <h3 className="mt-4 mb-1 text-[19px] font-bold [overflow-wrap:anywhere]">{site.name}</h3>
      <p className="mb-3 text-sm text-ink-muted">
        {[site.industry, versions, `updated ${updatedAgo(site.updatedAt)}`].filter(Boolean).join(', ')}
      </p>
      <p className={cx('mb-4 inline-flex items-center gap-2 text-[14.5px] font-semibold', status.tone)}>
        <span aria-hidden="true" className={cx('size-[9px] rounded-full bg-current', status.dot)} />
        {status.label}
      </p>
      <div className="mt-auto flex flex-wrap gap-2">
        {site.openGenerationId && (
          <Link href={`/sites/${site.openGenerationId}`} className={button('primary')}>
            {site.state === 'failed' ? 'Open and try again' : 'Open and edit'}
          </Link>
        )}
        {site.liveGenerationId && (
          <a href={previewUrlFor(site.liveGenerationId)} target="_blank" rel="noreferrer" className={button('ghost')}>
            View website
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
    </li>
  );
}
