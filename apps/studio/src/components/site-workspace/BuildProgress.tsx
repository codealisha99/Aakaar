'use client';

import { useEffect, useRef } from 'react';
import { animateProgressFill } from '../../lib/motion';
import { activeStepIndex, BUILD_STEPS, progressPercent } from '../../lib/site-progress';
import { card, cx, display, errorText, eyebrow, noticeText } from '../ui';

interface Props {
  status: string;
  pollError: string | null;
}

export function BuildProgress({ status, pollError }: Props) {
  const fillRef = useRef<HTMLDivElement | null>(null);
  const percent = progressPercent(status);
  const current = activeStepIndex(status);
  const step = BUILD_STEPS[current];

  useEffect(() => {
    animateProgressFill(fillRef.current, percent);
  }, [percent]);

  return (
    <section aria-labelledby="sw-build-title" className={cx(card, 'p-[clamp(24px,4vw,48px)]')}>
      <p className={eyebrow}>Building your site</p>
      <div role="status" aria-live="polite">
        <h2 id="sw-build-title" className={cx(display, 'mb-2.5 text-[clamp(28px,3.6vw,38px)]')}>
          {step?.headline}
        </h2>
        <p className={cx(noticeText, 'mb-7 max-w-[560px] text-[15px]')}>
          {step?.detail}
        </p>
      </div>

      <div
        role="progressbar"
        aria-label="Build progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1 overflow-hidden rounded-full bg-line"
      >
        <div ref={fillRef} className="h-full w-0 bg-olive" />
      </div>

      <ol aria-label="Build steps" className="mt-7 grid list-none gap-3.5 p-0">
        {BUILD_STEPS.map((s, index) => {
          const done = index < current;
          const active = index === current && status !== 'completed';
          return (
            <li
              key={s.key}
              aria-current={active ? 'step' : undefined}
              className={cx(
                'flex items-center gap-3 text-[14.5px]',
                done || active ? 'text-ink' : 'text-ink-muted',
                active && 'font-semibold',
              )}
            >
              <span
                aria-hidden="true"
                className={cx(
                  'inline-flex size-5.5 shrink-0 items-center justify-center rounded-full border text-[11px]',
                  done ? 'border-olive bg-olive text-white' : active ? 'border-olive text-olive' : 'border-line-strong',
                )}
              >
                {done ? '✓' : active ? '•' : ''}
              </span>
              {s.label}
              {done && <span className="sr-only"> (done)</span>}
            </li>
          );
        })}
      </ol>

      {pollError ? (
        <p role="alert" className={cx(errorText, 'mt-6')}>
          {pollError} We will keep trying.
        </p>
      ) : (
        <p className={cx(noticeText, 'mt-6')}>
          This usually takes a few minutes. You can leave this page; the build keeps going.
        </p>
      )}
    </section>
  );
}
