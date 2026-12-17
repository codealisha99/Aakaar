'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { humanize, statusTone } from './format';

export function StatusPill({ status, live = false }: { status: string; live?: boolean }) {
  const tone = statusTone(status);
  return (
    <span className="dv-pill" data-tone={tone}>
      <i className={live && tone === 'busy' ? 'is-live' : undefined} aria-hidden="true" />
      {humanize(status)}
    </span>
  );
}

export function Tag({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warm' | 'cool' }) {
  return (
    <span className="dv-tagpill" data-tone={tone}>
      {children}
    </span>
  );
}

/** Copies text and confirms in place. Falls back silently where the clipboard API is blocked. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');

  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), 1600);
    return () => clearTimeout(t);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('done');
    } catch {
      setState('failed');
    }
  };

  return (
    <button type="button" className="dv-copy" onClick={copy} data-state={state} aria-label={`${label}: ${text}`}>
      <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
        {state === 'done' ? (
          <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path d="M5 5V2.5h8.5V11H11M2.5 5H11v8.5H2.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        )}
      </svg>
      <span aria-live="polite">{state === 'done' ? 'Copied' : state === 'failed' ? 'Blocked' : label}</span>
    </button>
  );
}

/** A shell command with a copy button, for empty and error states. */
export function Command({ cmd }: { cmd: string }) {
  return (
    <span className="dv-cmd">
      <code>{cmd}</code>
      <CopyButton text={cmd} />
    </span>
  );
}

export function Panel({
  title,
  actions,
  children,
  id,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section className="dv-panel" id={id} aria-labelledby={id ? `${id}-title` : undefined}>
      <div className="dv-panel-head">
        <h2 id={id ? `${id}-title` : undefined}>{title}</h2>
        {actions && <div className="dv-panel-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
