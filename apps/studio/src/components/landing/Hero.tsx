'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../../lib/motion';
import { QUESTION_COUNT } from './content';
import { MiniSite } from './MiniSite';
import { RollLabel } from './RollLabel';
import { SHOWCASE } from './showcase';

const CYCLE_MS = 4200;

export function Hero() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion()) setPaused(true);
  }, []);

  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => setIndex((n) => (n + 1) % SHOWCASE.length), CYCLE_MS);
    return () => clearTimeout(t);
  }, [index, paused]);

  const site = SHOWCASE[index] ?? SHOWCASE[0]!;
  const pick = (i: number) => {
    setIndex(i);
    setPaused(true);
  };

  return (
    <section className="lp-hero lp-wrap">
      <h1 className="lp-h1" aria-label="Tell us about your business. We’ll build its website.">
        <span aria-hidden="true" className="lp-h1-line">Tell us about your</span>
        <span aria-hidden="true" className="lp-h1-swap">
          {/* Every phrase occupies the same grid cell, so the line height fits the longest one and never jumps. */}
          {SHOWCASE.map((s) => (
            <span key={s.id} className="lp-h1-cell" data-active={s.id === site.id || undefined}>
              <span key={s.id === site.id ? `on-${index}` : 'off'} className="lp-shape">
                {s.phrase}.
              </span>
            </span>
          ))}
        </span>
        <span aria-hidden="true" className="lp-h1-line">We’ll build its website.</span>
      </h1>

      <div className="lp-hero-grid">
        <div className="lp-hero-copy">
          <p className="lp-lede">
            Answer {QUESTION_COUNT} plain questions by typing or speaking, in English or{' '}
            <span lang="hi">हिंदी</span>. Add a few real photos. Aakaar designs, builds and tests a
            website made around your business, not poured into a template.
          </p>
          <div className="lp-actions">
            <Link href="/discover" className="lp-btn lp-btn--primary lp-btn--lg">
              <RollLabel text="Start your website" />
            </Link>
            <a href="#how" className="lp-btn lp-btn--ghost lp-btn--lg">
              <RollLabel text="See how it works" />
            </a>
          </div>
          <p className="lp-fine">About six minutes. No design skills, no templates, no prompts.</p>
        </div>

        <div className="lp-showcase">
          <div className="lp-showcase-bar">
            <div className="lp-tabs" role="group" aria-label="Example businesses">
              {SHOWCASE.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  className="lp-tab"
                  aria-pressed={i === index}
                  onClick={() => pick(i)}
                >
                  {s.tab}
                  {i === index && !paused && <span key={index} className="lp-tab-timer" />}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="lp-pause"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Play examples' : 'Pause examples'}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                {paused ? (
                  <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" />
                ) : (
                  <path d="M3 1.5h2v9H3zM7 1.5h2v9H7z" fill="currentColor" />
                )}
              </svg>
            </button>
          </div>

          <div className="lp-browser" aria-hidden="true">
            <div className="lp-browser-top">
              <span className="lp-dots">
                <i />
                <i />
                <i />
              </span>
              <span className="lp-url">{site.domain}</span>
              <span className="lp-example">Example</span>
            </div>
            <div className="lp-browser-view">
              <div key={site.id} className="lp-build">
                <MiniSite site={site} />
              </div>
            </div>
          </div>
          <p className="lp-showcase-note">
            Four businesses, four websites. None of them started from a template.
          </p>
        </div>
      </div>
    </section>
  );
}
