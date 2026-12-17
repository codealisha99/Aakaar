'use client';

import { useEffect, useRef } from 'react';
import { animateProgressFill } from '../../lib/motion';
import { activeStepIndex, BUILD_STEPS, progressPercent } from '../../lib/site-progress';
import { eyebrow, noticeText, surface } from './styles';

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
    <section
      aria-labelledby="sw-build-title"
      style={{ ...surface, padding: 'clamp(24px, 4vw, 48px)' }}
    >
      <p style={eyebrow}>Building your site</p>
      <div role="status" aria-live="polite">
        <h2
          id="sw-build-title"
          className="aakaar-display"
          style={{ margin: '0 0 10px', fontSize: 'clamp(28px, 3.6vw, 38px)' }}
        >
          {step?.headline}
        </h2>
        <p
          style={{
            ...noticeText,
            fontSize: 15,
            marginBottom: 28,
            maxWidth: 560,
          }}
        >
          {step?.detail}
        </p>
      </div>

      <div
        role="progressbar"
        aria-label="Build progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        style={{
          height: 4,
          borderRadius: 999,
          backgroundColor: 'var(--border-hairline)',
          overflow: 'hidden',
        }}
      >
        <div
          ref={fillRef}
          style={{
            height: '100%',
            width: 0,
            backgroundColor: 'var(--accent-olive)',
          }}
        />
      </div>

      <ol
        aria-label="Build steps"
        style={{
          listStyle: 'none',
          margin: '28px 0 0',
          padding: 0,
          display: 'grid',
          gap: 14,
        }}
      >
        {BUILD_STEPS.map((s, index) => {
          const done = index < current;
          const active = index === current && status !== 'completed';
          return (
            <li
              key={s.key}
              aria-current={active ? 'step' : undefined}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                fontSize: 14.5,
                color: done || active ? 'var(--ink-primary)' : 'var(--ink-muted)',
                fontWeight: active ? 600 : 400,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 999,
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 11,
                  border: `1px solid ${done || active ? 'var(--accent-olive)' : 'var(--border-strong)'}`,
                  backgroundColor: done ? 'var(--accent-olive)' : 'transparent',
                  color: done ? '#FAF9F6' : 'var(--accent-olive)',
                }}
              >
                {done ? '✓' : active ? '•' : ''}
              </span>
              {s.label}
              {done && <span className="sw-sr-only"> (done)</span>}
            </li>
          );
        })}
      </ol>

      {pollError ? (
        <p role="alert" style={{ ...noticeText, color: 'var(--danger)', marginTop: 24 }}>
          {pollError} We will keep trying.
        </p>
      ) : (
        <p style={{ ...noticeText, marginTop: 24 }}>
          This usually takes a few minutes. You can leave this page; the build keeps going.
        </p>
      )}
    </section>
  );
}
