import Link from 'next/link';
import { cx } from '../ui';

export function Wordmark({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Aakaar home"
      className={cx(
        'group/mark inline-flex items-center gap-[9px] font-display text-[22px] font-extrabold leading-none tracking-[-0.02em] wdth-100 transition-[font-variation-settings] duration-500 ease-spring hover:wdth-135',
        onDark ? 'text-white' : 'text-ink',
      )}
    >
      <svg
        width="26"
        height="26"
        viewBox="0 0 26 26"
        aria-hidden="true"
        className="transition-transform duration-500 ease-spring group-hover/mark:-rotate-8 group-hover/mark:scale-106"
      >
        <rect width="26" height="26" rx="7" fill="currentColor" />
        <path d="M7.5 19.5 13 6.5l5.5 13" stroke="var(--color-marigold)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9.6 15h6.8" stroke={onDark ? 'var(--color-ink)' : '#fff'} strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span>Aakaar</span>
    </Link>
  );
}
