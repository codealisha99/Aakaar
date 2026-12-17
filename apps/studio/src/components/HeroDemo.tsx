'use client';

import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../lib/motion';

const ANSWER = 'Morrow & Crumb — a sourdough bakery in Mysuru';
const FINAL_STAGE = 5;
const STAGE_MS = [900, 2200, 1100, 1100, 1200, 3600];

/**
 * Looping illustration of the product: a question, the owner's answer, their photo,
 * and the website that grows out of it. Clearly labelled as an example.
 */
export function HeroDemo() {
  const [stage, setStage] = useState(0);
  const [typed, setTyped] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setStage(FINAL_STAGE);
      setTyped(ANSWER.length);
      return;
    }
    const timer = setTimeout(() => {
      setStage((s) => (s >= FINAL_STAGE ? 0 : s + 1));
      if (stage >= FINAL_STAGE) setTyped(0);
    }, STAGE_MS[stage]);
    return () => clearTimeout(timer);
  }, [stage]);

  useEffect(() => {
    if (stage !== 1 || typed >= ANSWER.length) return;
    const t = setTimeout(() => setTyped((n) => n + 1), 38);
    return () => clearTimeout(t);
  }, [stage, typed]);

  const show = (from: number) => ({
    opacity: stage >= from ? 1 : 0,
    transform: stage >= from ? 'none' : 'translateY(10px)',
    transition: 'opacity .6s var(--ease-out), transform .6s var(--ease-out)',
  });

  return (
    <div aria-hidden="true" style={{ position: 'relative' }}>
      <div
        className="card"
        style={{ padding: 20, boxShadow: 'var(--shadow-lift)', borderRadius: 'var(--radius-xl)' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
          <span className="badge">Discovery · 01 / 11</span>
          <span className="badge">Example</span>
        </div>

        {/* Question */}
        <p className="aakaar-display" style={{ fontSize: 26, margin: '0 0 14px' }}>
          First, what is your business called?
        </p>

        {/* Answer typing */}
        <div
          className="field"
          style={{ minHeight: 52, display: 'flex', alignItems: 'center', fontSize: 15, ...show(1) }}
        >
          {ANSWER.slice(0, stage >= 2 ? ANSWER.length : typed)}
          {stage === 1 && (
            <span
              style={{
                width: 2,
                height: 18,
                marginLeft: 2,
                background: 'var(--accent-olive)',
                animation: 'caret 1s steps(1) infinite',
              }}
            />
          )}
        </div>

        {/* Uploaded photo chip */}
        <div style={{ display: 'flex', gap: 8, marginTop: 12, ...show(2) }}>
          <span className="chip">
            <span
              style={{
                width: 18,
                height: 18,
                borderRadius: 4,
                background: 'linear-gradient(135deg,#d7b98e,#8b5a3c)',
              }}
            />
            storefront.jpg
          </span>
          <span className="chip">
            <span style={{ fontFamily: 'var(--font-display)', fontSize: 14 }}>M&amp;C</span>
            logo.png
          </span>
        </div>

        {/* Website taking shape */}
        <div
          style={{
            marginTop: 18,
            borderRadius: 14,
            overflow: 'hidden',
            border: '1px solid var(--border-hairline)',
            background: '#fffdf8',
            ...show(3),
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 12px',
              borderBottom: '1px solid var(--border-hairline)',
              background: 'var(--bg-surface)',
            }}
          >
            {['#e0a39a', '#e6cf8f', '#a9c3a0'].map((c) => (
              <span key={c} style={{ width: 8, height: 8, borderRadius: '50%', background: c }} />
            ))}
            <span className="aakaar-mono" style={{ fontSize: 10, color: 'var(--ink-muted)', marginLeft: 8 }}>
              morrowandcrumb.in
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 14, padding: 16 }}>
            <div>
              <div style={{ fontFamily: 'var(--font-display)', fontSize: 24, lineHeight: 1.05 }}>
                Morrow &amp; Crumb
              </div>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)', margin: '6px 0 12px' }}>
                Slow-fermented sourdough, baked every morning in Mysuru.
              </div>
              <div style={{ display: 'flex', gap: 6, ...show(4) }}>
                <span style={{ fontSize: 10, padding: '5px 10px', borderRadius: 999, background: '#3a2a20', color: '#fff' }}>
                  Visit the bakery
                </span>
                <span style={{ fontSize: 10, padding: '5px 10px', borderRadius: 999, border: '1px solid #3a2a20' }}>
                  Menu
                </span>
              </div>
            </div>
            <div
              style={{
                borderRadius: 10,
                minHeight: 96,
                background: 'linear-gradient(135deg,#e9d2ad 0%,#b9825a 60%,#6f4630 100%)',
              }}
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8, padding: '0 16px 16px', ...show(4) }}>
            {['Country loaf', 'Croissant', 'Celebration cake'].map((name) => (
              <div key={name} style={{ borderRadius: 8, border: '1px solid var(--border-hairline)', padding: 8 }}>
                <div style={{ height: 28, borderRadius: 6, background: 'var(--bg-surface)', marginBottom: 6 }} />
                <div style={{ fontSize: 9.5 }}>{name}</div>
              </div>
            ))}
          </div>
        </div>

        {/* QA check */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginTop: 14,
            fontSize: 12,
            color: 'var(--success)',
            ...show(5),
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--success)' }} />
          Built and checked on desktop &amp; mobile
        </div>
      </div>
    </div>
  );
}
