'use client';

import Link from 'next/link';

/** App-wide wordmark, matching the landing page's. */
export function AakaarBrandMark({ compact = false }: { compact?: boolean }) {
  const size = compact ? 22 : 26;
  return (
    <Link href="/" data-gsap="brand-mark" className="aakaar-focus-ring aakaar-wordmark" aria-label="Aakaar home">
      <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
        <rect width="26" height="26" rx="7" fill="var(--ink-primary)" />
        <path d="M7.5 19.5 13 6.5l5.5 13" stroke="var(--accent-marigold)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.6 15h6.8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span style={{ fontSize: compact ? 19 : 22 }}>Aakaar</span>
    </Link>
  );
}
