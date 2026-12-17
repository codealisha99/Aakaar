'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { cx } from '../ui';
import { toneText } from './classes';
import { humanize, statusTone, type StatusTone } from './format';

const PILL_TONES: Record<StatusTone, string> = {
  ok: 'bg-dv-ok/14 text-dv-ok',
  busy: 'bg-marigold/14 text-marigold',
  bad: 'bg-dv-bad/14 text-dv-bad',
};

const TAG_TONES = {
  plain: 'bg-dv-raised text-dv-muted',
  warm: 'bg-marigold/10 text-[#ffd27a]',
  cool: 'bg-dv-cool/12 text-dv-cool',
} as const;

export function StatusPill({ status, live = false }: { status: string; live?: boolean }) {
  const tone = statusTone(status);
  return (
    <span
      className={cx(
        'inline-flex items-center gap-[7px] whitespace-nowrap rounded-full px-2.5 py-[3px] text-[12.5px] font-semibold',
        PILL_TONES[tone],
      )}
    >
      <i className={cx('size-[7px] rounded-full bg-current', live && tone === 'busy' && 'animate-live')} aria-hidden="true" />
      {humanize(status)}
    </span>
  );
}

export function Tag({ children, tone = 'plain' }: { children: ReactNode; tone?: keyof typeof TAG_TONES }) {
  return (
    <span className={cx('inline-flex whitespace-nowrap rounded-sm px-2 py-0.5 text-xs font-semibold', TAG_TONES[tone])}>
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
    <button
      type="button"
      className={cx(
        'inline-flex items-center gap-[5px] rounded-sm border px-[7px] py-0.5 text-[11.5px] font-medium leading-[1.4] transition-colors duration-200',
        state === 'done' ? 'border-dv-ok/40 text-dv-ok' : 'border-dv-line text-dv-muted hover:border-dv-line-strong hover:text-dv-text',
      )}
      onClick={copy}
      aria-label={`${label}: ${text}`}
    >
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
    <span className="inline-flex items-center gap-2.5 rounded-md border border-dv-line bg-dv-sunk py-2 pr-2 pl-3.5">
      <code className="before:text-dv-muted before:content-['$_']">{cmd}</code>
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
    <section
      className="mb-5 scroll-mt-[120px] rounded-2xl border border-dv-line bg-dv-panel p-5"
      id={id}
      aria-labelledby={id ? `${id}-title` : undefined}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id={id ? `${id}-title` : undefined} className="text-base font-bold">
          {title}
        </h2>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export interface Stat {
  label: string;
  value: ReactNode;
  tone?: StatusTone;
}

/** A row of headline numbers. Five-up collapses to three, then two with the last spanning. */
export function Stats({ stats }: { stats: Stat[] }) {
  const five = stats.length === 5;
  return (
    <dl
      className={cx(
        'mb-5 grid gap-px overflow-hidden rounded-2xl border border-dv-line bg-dv-line max-[760px]:grid-cols-2',
        five ? 'grid-cols-5 max-[1100px]:grid-cols-3 max-[760px]:[&>div:last-child]:col-span-full' : 'grid-cols-4',
      )}
    >
      {stats.map((s) => (
        <div key={s.label} className="bg-dv-panel px-[18px] py-4">
          <dt className="text-[12.5px] text-dv-muted">{s.label}</dt>
          <dd
            className={cx(
              'mt-1 font-display text-[28px] font-extrabold wdth-80 tabular-nums leading-[1.1]',
              s.tone && toneText[s.tone],
            )}
          >
            {s.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
