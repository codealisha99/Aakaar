'use client';

import Link from 'next/link';
import { START_HREF } from '../../lib/routes';
import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../../lib/motion';
import { button, cx } from '../ui';
import { wrap } from './classes';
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
    <section className={cx(wrap, 'pt-[clamp(48px,8vw,104px)] pb-[clamp(64px,8vw,112px)]')}>
      <h1
        className="isolate mb-7 font-display text-[clamp(42px,7.4vw,96px)] font-extrabold leading-[0.98] tracking-[-0.035em] wdth-88 max-[760px]:wdth-72"
        aria-label="Tell us about your business. We’ll build its website."
      >
        <span aria-hidden="true" className="block animate-rise">Tell us about your</span>
        <span aria-hidden="true" className="grid animate-[rise_0.9s_var(--ease-out)_0.08s_both]">
          {/* Every phrase occupies the same grid cell, so the line height fits the longest one and never jumps. */}
          {SHOWCASE.map((s) => {
            const active = s.id === site.id;
            return (
              <span key={s.id} className={cx('[grid-area:1/1]', active ? 'visible' : 'invisible')}>
                <span key={active ? `on-${index}` : 'off'} className={cx('marker px-[0.04em]', active && 'animate-shape')}>
                  {s.phrase}.
                </span>
              </span>
            );
          })}
        </span>
        <span aria-hidden="true" className="block animate-[rise_0.9s_var(--ease-out)_0.16s_both] text-ink-2">
          We’ll build its website.
        </span>
      </h1>

      {/* Text first, then the example websites below it. */}
      <div className="animate-[fade-up_0.8s_var(--ease-out)_0.3s_both]">
        <p className="mb-8 max-w-[52ch] text-[clamp(15.5px,1.15vw,17px)] leading-[1.65] text-ink-2">
          Answer {QUESTION_COUNT} plain questions by typing or speaking, in English or{' '}
          <span lang="hi">हिंदी</span>. Add a few real photos. Aakaar designs, builds and tests a
          website made around your business, not poured into a template.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link href={START_HREF} className={cx(button('primary', 'lg'), 'max-[420px]:w-full')}>
            <RollLabel text="Start your website" />
          </Link>
          <a href="#how" className={cx(button('ghost', 'lg'), 'max-[420px]:w-full')}>
            <RollLabel text="See how it works" />
          </a>
        </div>
        <p className="mt-5 text-[13.5px] text-ink-2">About six minutes. No design skills, no templates, no prompts.</p>
      </div>

      <div className="mt-[clamp(56px,7vw,96px)] animate-[fade-up_1s_var(--ease-out)_0.5s_both]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex items-center gap-2">
            <div
              className="flex gap-1 overflow-x-auto rounded-lg bg-mist p-1 [scrollbar-width:none]"
              role="group"
              aria-label="Example businesses"
            >
              {SHOWCASE.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  className="relative overflow-hidden whitespace-nowrap rounded-md px-3.5 py-2 text-sm font-medium leading-[1.2] text-ink-2 transition-[background-color,color,box-shadow] duration-200 hover:text-ink aria-pressed:bg-white aria-pressed:text-ink aria-pressed:shadow-[0_1px_3px_rgb(27_30_79/0.14)]"
                  aria-pressed={i === index}
                  onClick={() => pick(i)}
                >
                  {s.tab}
                  {i === index && !paused && (
                    <span key={index} className="absolute inset-x-2.5 bottom-[3px] h-0.5 origin-left animate-timer rounded-[2px] bg-marigold" />
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="grid size-9 flex-none place-items-center rounded-full bg-mist text-ink transition-[scale,background-color] duration-200 ease-spring hover:scale-108 hover:bg-[#e6e6ef]"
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
          <p className="text-[13.5px] text-ink-2">Four businesses, four websites. None of them started from a template.</p>
        </div>

        <div
          className="overflow-hidden rounded-[20px] border border-line bg-white shadow-[0_1px_2px_rgb(27_30_79/0.06),0_50px_100px_-50px_rgb(27_30_79/0.5)] transition-[translate,box-shadow] duration-[600ms] ease-out hover:-translate-y-1 hover:shadow-[0_1px_2px_rgb(27_30_79/0.06),0_60px_110px_-50px_rgb(27_30_79/0.6)]"
          aria-hidden="true"
        >
          <div className="flex items-center gap-3 border-b border-line bg-ivory px-3.5 py-2.5">
            <span className="flex gap-1.5">
              {[0, 1, 2].map((i) => (
                <i key={i} className="size-2.5 rounded-full bg-[#dcdce6]" />
              ))}
            </span>
            <span className="mx-auto max-w-[300px] flex-1 rounded-[8px] bg-mist px-3 py-1 text-center text-[12.5px] text-ink-2">
              {site.domain}
            </span>
            <span className="rounded-sm bg-marigold/20 px-2 py-[3px] text-[11.5px] font-semibold text-[#7a4c00]">Example</span>
          </div>
          {/* Wide and short on large screens so the hero still fits; taller on phones so the mini sites stay legible. */}
          <div className="@container relative aspect-[16/11] bg-mist min-[1000px]:aspect-[2/1]">
            <div key={site.id} className="absolute inset-0 animate-build">
              <MiniSite site={site} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
