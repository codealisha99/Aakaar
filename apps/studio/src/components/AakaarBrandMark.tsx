'use client';

import Link from 'next/link';

export function AakaarBrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      data-gsap="brand-mark"
      className="aakaar-focus-ring"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 10,
        textDecoration: 'none',
        color: 'var(--ink-primary)',
      }}
    >
      <svg
        width={compact ? 24 : 28}
        height={compact ? 24 : 28}
        viewBox="0 0 28 28"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2"
          width="24"
          height="24"
          rx="4"
          stroke="var(--ink-primary)"
          strokeWidth="1.4"
        />
        <path
          d="M8 21L14 7L20 21"
          stroke="var(--accent-olive)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <line
          x1="10.2"
          y1="16.2"
          x2="17.8"
          y2="16.2"
          stroke="var(--ink-primary)"
          strokeWidth="1.3"
        />
      </svg>
      <span
        style={{
          fontFamily: 'var(--font-display)',
          fontSize: compact ? 22 : 25,
          letterSpacing: '-0.02em',
          lineHeight: 1,
        }}
      >
        Aakaar
      </span>
    </Link>
  );
}
