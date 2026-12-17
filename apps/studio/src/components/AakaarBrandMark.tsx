'use client';

import Link from 'next/link';
import { cx, focusRing } from './ui';

/** App-wide wordmark, matching the landing page's. The width axis stretches on hover. */
export function AakaarBrandMark({ compact = false, tone = 'light' }: { compact?: boolean; tone?: 'light' | 'dark' }) {
  const dark = tone === 'dark';
  const size = compact ? 22 : 26;
  return (
    <Link
      href="/"
      data-gsap="brand-mark"
      // `aakaar-wordmark` is a styling hook only.
      className={cx(
        'aakaar-wordmark inline-flex items-center gap-[9px] font-display font-extrabold leading-none tracking-[-0.02em] no-underline',
        dark ? 'text-white' : 'text-ink',
        'wdth-100 transition-[font-variation-settings] duration-500 ease-spring hover:wdth-135',
        focusRing,
      )}
      aria-label="Aakaar home"
    >
      <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <rect width="26" height="26" rx="7" className={dark ? 'fill-dv-raised' : 'fill-ink'} />
        <path
          d="M7.5 19.5 13 6.5l5.5 13"
          className="stroke-marigold"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M9.6 15h6.8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className={compact ? 'text-[19px]' : 'text-[22px]'}>Aakaar</span>
    </Link>
  );
}
