import Link from 'next/link';

export function Wordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link href="/" className={`lp-wordmark${onDark ? ' is-dark' : ''}`} aria-label="Aakaar home">
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
        <rect width="26" height="26" rx="7" fill="currentColor" />
        <path d="M7.5 19.5 13 6.5l5.5 13" stroke="var(--lp-marigold)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.6 15h6.8" stroke="var(--lp-mark-bar)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span>Aakaar</span>
    </Link>
  );
}
