import Link from 'next/link';
import type { ReactNode } from 'react';
import { AakaarBrandMark } from '../AakaarBrandMark';
import './dev.css';

interface Props {
  apiUrl: string;
  /** undefined = not checked on this page. */
  apiReachable?: boolean;
  children: ReactNode;
}

/** Frame for every developer-console page: brand, console nav, API status. */
export function DevShell({ apiUrl, apiReachable, children }: Props) {
  return (
    <div className="dv">
      <header className="dv-top">
        <div className="dv-top-inner">
          <div className="dv-brand">
            <AakaarBrandMark compact />
            <span className="dv-tag">Developer</span>
          </div>
          <nav className="dv-nav" aria-label="Developer console">
            <Link href="/studio">Generations</Link>
            <Link href="/">Customer site</Link>
          </nav>
          <span
            className="dv-api"
            data-state={apiReachable === undefined ? 'unknown' : apiReachable ? 'up' : 'down'}
            title={apiUrl}
          >
            <i aria-hidden="true" />
            <span className="dv-sr">API {apiReachable === false ? 'unreachable' : 'reachable'} at </span>
            <code>{apiUrl.replace(/^https?:\/\//, '')}</code>
          </span>
        </div>
      </header>
      <main className="dv-main">{children}</main>
    </div>
  );
}
