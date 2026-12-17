import Link from 'next/link';
import type { ReactNode } from 'react';
import { AakaarBrandMark } from '../AakaarBrandMark';
import { cx } from '../ui';

interface Props {
  apiUrl: string;
  /** undefined = not checked on this page. */
  apiReachable?: boolean;
  children: ReactNode;
}

const API_DOT = {
  unknown: 'bg-dv-muted',
  up: 'bg-dv-ok shadow-[0_0_0_3px_rgb(76_195_138/0.2)]',
  down: 'bg-dv-bad shadow-[0_0_0_3px_rgb(255_122_107/0.2)]',
} as const;

const navLink =
  'rounded-[8px] px-3 py-1.5 font-medium text-dv-muted transition-colors duration-200 hover:bg-dv-raised hover:text-dv-text';

/** Frame for every developer-console page: brand, console nav, API status. */
export function DevShell({ apiUrl, apiReachable, children }: Props) {
  const apiState = apiReachable === undefined ? 'unknown' : apiReachable ? 'up' : 'down';
  return (
    <div
      className={cx(
        'min-h-screen bg-dv-bg text-[14.5px] leading-[1.55] text-dv-text scheme-dark selection:bg-marigold selection:text-ink',
        // Low-specificity defaults, so any element's own utilities win.
        '[:where(&)_code]:text-[0.88em]',
        '[:where(&)_:focus-visible]:rounded-sm [:where(&)_:focus-visible]:outline-2 [:where(&)_:focus-visible]:outline-offset-2 [:where(&)_:focus-visible]:outline-marigold',
      )}
    >
      <header className="sticky top-0 z-30 border-b border-dv-line bg-dv-bg/85 backdrop-blur-[14px] backdrop-saturate-140">
        <div className="mx-auto flex max-w-[1280px] items-center gap-6 px-6 py-2.5">
          <div className="flex items-center gap-2.5">
            <AakaarBrandMark compact tone="dark" />
            <span className="rounded-sm bg-marigold/16 px-2 py-0.5 text-xs font-semibold text-marigold">Developer</span>
          </div>
          <nav className="flex gap-1 max-[760px]:hidden" aria-label="Developer console">
            <Link href="/studio" className={navLink}>
              Generations
            </Link>
            <Link href="/" className={navLink}>
              Customer site
            </Link>
          </nav>
          <span
            className="ml-auto inline-flex max-w-[280px] items-center gap-2 rounded-[8px] border border-dv-line px-2.5 py-[5px] text-[12.5px] text-dv-muted max-[760px]:p-1.5"
            title={apiUrl}
          >
            <i aria-hidden="true" className={cx('size-2 flex-none rounded-full', API_DOT[apiState])} />
            <span className="sr-only">API {apiReachable === false ? 'unreachable' : 'reachable'} at </span>
            <code className="truncate max-[760px]:hidden">{apiUrl.replace(/^https?:\/\//, '')}</code>
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-[1280px] px-6 pt-9 pb-20 max-[760px]:px-4 max-[760px]:pt-6 max-[760px]:pb-16">
        {children}
      </main>
    </div>
  );
}
