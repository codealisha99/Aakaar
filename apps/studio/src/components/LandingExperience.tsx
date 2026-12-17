import Link from 'next/link';
import { START_HREF } from '../lib/routes';
import type { ReactNode } from 'react';
import { DISCOVERY_QUESTIONS } from '../lib/questionnaire/questions';
import { button, cx } from './ui';
import { h2, reqDot, section, wrap } from './landing/classes';
import { FAQ, JOURNEY, READY, STEPS } from './landing/content';
import { FooterWordmark } from './landing/FooterWordmark';
import { Hero } from './landing/Hero';
import { RollLabel } from './landing/RollLabel';
import { SiteHeader } from './landing/SiteHeader';
import { Wordmark } from './landing/Wordmark';

const ruled = 'border-t border-line';
const footLink =
  'block w-fit py-[5px] text-white bg-[linear-gradient(var(--color-marigold),var(--color-marigold))] bg-no-repeat bg-[position:0_100%] bg-[size:0_2px] transition-[background-size] duration-[350ms] ease-out hover:bg-[size:100%_2px]';
const plusBar =
  "before:absolute before:top-1/2 before:left-1/2 before:-mt-px before:-ml-1.5 before:h-0.5 before:w-3 before:rounded-[2px] before:bg-ink before:content-[''] after:absolute after:top-1/2 after:left-1/2 after:-mt-px after:-ml-1.5 after:h-0.5 after:w-3 after:rounded-[2px] after:bg-ink after:content-['']";

function SectionHead({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className="mb-[clamp(40px,5vw,72px)] grid grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] items-end gap-x-16 gap-y-6 max-[1000px]:grid-cols-1">
      <h2 id={id} className={h2}>
        {title}
      </h2>
      <p className="max-w-[46ch] text-ink-2">{children}</p>
    </div>
  );
}

export function LandingExperience() {
  return (
    <div className="overflow-x-clip bg-paper text-[17px] leading-[1.6] text-ink [&_:focus-visible]:outline-[2.5px] [&_:focus-visible]:outline-offset-3 [&_:focus-visible]:outline-ink">
      <a
        href="#main"
        className="absolute -top-[60px] left-4 z-100 rounded-md bg-ink px-4 py-2.5 text-white transition-[top] duration-200 ease-out focus:top-4"
      >
        Skip to content
      </a>
      <SiteHeader />

      <main id="main">
        <Hero />

        <section className={cx(section, ruled, wrap)} id="how" aria-labelledby="how-title">
          <SectionHead id="how-title" title="From a conversation to a website.">
            Most builders hand you a template and a blank page. Aakaar starts with your business, asks what it needs to know, and does the rest.
          </SectionHead>
          <ol className="grid grid-cols-3 border-t-2 border-ink max-[760px]:grid-cols-1">
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                className="group/step border-line py-6 [&+&]:border-t min-[761px]:pt-7 min-[761px]:pr-7 min-[761px]:pb-2 min-[761px]:[&+&]:border-t-0 min-[761px]:[&+&]:border-l min-[761px]:[&+&]:pl-7"
              >
                <span
                  className="mb-4 block font-display text-[clamp(72px,9vw,128px)] font-extrabold leading-[0.85] wdth-60 text-ink transition-[font-variation-settings,color] duration-[600ms] ease-spring group-hover/step:wdth-140 group-hover/step:text-marigold-deep min-[761px]:mb-7"
                  aria-hidden="true"
                >
                  {i + 1}
                </span>
                <h3 className="mb-2.5 text-[21px] font-bold tracking-[-0.01em] transition-[translate] duration-[450ms] ease-spring group-hover/step:translate-x-1">{s.title}</h3>
                <p className="max-w-[36ch] text-[15.5px] text-ink-2">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={cx(section, ruled, wrap)} id="questions" aria-labelledby="q-title">
          <SectionHead id="q-title" title="Every question, before you begin.">
            No surprises. These are the exact questions you&rsquo;ll answer.{' '}
            <span className="whitespace-nowrap font-medium text-ink">
              <i className={reqDot} aria-hidden="true" /> Marked ones are needed
            </span>{' '}
            so your website is accurate; the rest make it personal.
          </SectionHead>
          <ol className="grid grid-cols-2 gap-x-14 max-[760px]:grid-cols-1">
            {DISCOVERY_QUESTIONS.map((q) => (
              <li
                key={q.id}
                className="group/q grid grid-cols-[36px_1fr_12px] items-baseline gap-3 border-b border-line py-[18px] text-base transition-[padding-left,border-color] duration-[350ms] ease-out hover:border-ink/30 hover:pl-2"
              >
                <span className="font-display font-bold wdth-70 text-ink-2 transition-[color,font-variation-settings] duration-[350ms] ease-out group-hover/q:wdth-110 group-hover/q:text-marigold-deep">{q.order}</span>
                <span>{q.title}</span>
                {q.required ? (
                  <span className={reqDot} title="Required">
                    <span className="sr-only">Required</span>
                  </span>
                ) : (
                  <span />
                )}
              </li>
            ))}
          </ol>
        </section>

        <section className={cx(section, 'bg-mist')} aria-labelledby="journey-title">
          <div className={wrap}>
            <SectionHead id="journey-title" title="What happens after you finish.">
              You never write prompts or pick templates. Each stage builds on what you shared, and you can watch it happen.
            </SectionHead>
            {/* The track (::before) fills (::after) as the section scrolls past. */}
            <ol className="relative grid grid-cols-6 gap-6 [--dot:14px] before:absolute before:inset-x-0 before:top-[calc(var(--dot)/2-1.5px)] before:h-[3px] before:rounded-[3px] before:bg-line before:content-[''] after:absolute after:inset-x-0 after:top-[calc(var(--dot)/2-1.5px)] after:h-[3px] after:origin-left after:rounded-[3px] after:bg-ink after:content-[''] after:scroll-fill max-[1000px]:grid-cols-3 max-[1000px]:gap-y-10 max-[1000px]:before:hidden max-[1000px]:after:hidden max-[760px]:grid-cols-1 max-[760px]:gap-7 max-[760px]:pl-[34px]">
              {JOURNEY.map((j) => (
                <li key={j.title} className="group/j relative z-1 transition-[translate] duration-[450ms] ease-spring hover:-translate-y-1">
                  <span
                    className="mb-6 block size-(--dot) scroll-pop rounded-full bg-marigold transition-[scale] duration-[450ms] ease-spring group-hover/j:scale-130 shadow-[0_0_0_4px_var(--color-mist),0_0_0_5.5px_var(--color-ink)] max-[760px]:absolute max-[760px]:top-1 max-[760px]:-left-[34px]"
                    aria-hidden="true"
                  />
                  <h3 className="mb-2 text-[16.5px] font-bold leading-[1.3]">{j.title}</h3>
                  <p className="text-[14.5px] leading-[1.55] text-ink-2">{j.detail}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={cx(section, ruled, wrap)} id="ready" aria-labelledby="ready-title">
          <SectionHead id="ready-title" title="Have these ready.">
            Gather these first and the questions take minutes. Tick them off as you go. You can&rsquo;t finish without the required ones; that&rsquo;s how we keep your website honest.
          </SectionHead>
          {/* Pure CSS: the "done" row appears once every required box is ticked. */}
          <div className="group/ready">
            <ul className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
              {READY.map((r) => (
                <li key={r.title}>
                  <label className="group/item grid h-full cursor-pointer grid-cols-[30px_1fr] gap-4 rounded-[18px] border-[1.5px] border-line p-[22px] transition-[border-color,background-color,scale,translate,box-shadow] duration-300 ease-spring hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_16px_32px_-20px_rgb(27_30_79/0.35)] active:translate-y-0 active:scale-[0.99] has-checked:border-success/45 has-checked:bg-success/5">
                    <input type="checkbox" className="peer sr-only" data-required={r.required || undefined} />
                    <span
                      className="grid size-[30px] place-items-center rounded-[9px] border-2 border-line-strong transition-[background-color,border-color,scale] duration-[350ms] ease-spring group-has-checked/item:scale-108 group-has-checked/item:border-success group-has-checked/item:bg-success peer-focus-visible:outline-[2.5px] peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ink"
                      aria-hidden="true"
                    >
                      <svg
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="#fff"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray="16"
                        className="size-[18px] [stroke-dashoffset:16] transition-[stroke-dashoffset] delay-50 duration-[350ms] ease-out group-has-checked/item:[stroke-dashoffset:0]"
                      >
                        <path d="M3.5 8.5l3 3 6-7" />
                      </svg>
                    </span>
                    <span className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1">
                      <strong className="text-[17.5px]">{r.title}</strong>
                      <span className={cx('text-[13px]', r.required ? 'font-semibold text-sindoor' : 'text-ink-2')}>
                        {r.required ? 'Required' : 'Optional'}
                      </span>
                      <span className="col-span-full text-[15px] text-ink-2">{r.body}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div
              className="mt-6 flex max-h-[120px] flex-wrap items-center justify-between gap-4 overflow-hidden py-1 text-lg font-semibold opacity-100 transition-[max-height,opacity,margin-top] duration-500 ease-out group-has-[[data-required]:not(:checked)]/ready:mt-0 group-has-[[data-required]:not(:checked)]/ready:max-h-0 group-has-[[data-required]:not(:checked)]/ready:py-0 group-has-[[data-required]:not(:checked)]/ready:opacity-0"
              role="status"
            >
              <span>You have everything you need.</span>
              <Link
                href={START_HREF}
                className={cx(button('primary'), 'group-has-[[data-required]:not(:checked)]/ready:invisible')}
              >
                <RollLabel text="Start your website" />
              </Link>
            </div>
          </div>
        </section>

        <section
          className={cx(
            section,
            ruled,
            wrap,
            'grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-start gap-x-[72px] gap-y-8 max-[1000px]:grid-cols-1',
          )}
          id="faq"
          aria-labelledby="faq-title"
        >
          <div className="sticky top-[110px] max-[1000px]:static">
            <h2 id="faq-title" className={h2}>
              Good to know.
            </h2>
            <p className="mt-5 max-w-[34ch] text-ink-2">
              Still unsure about something? The first question takes ten seconds, and you can leave any time. Your answers stay saved.
            </p>
          </div>
          <div className="border-t-2 border-ink">
            {FAQ.map((f) => (
              <details
                key={f.q}
                className="group/faq border-b border-line [interpolate-size:allow-keywords] details-content:h-0 details-content:overflow-clip details-content:transition-[height,content-visibility] details-content:duration-400 details-content:ease-out details-content:[transition-behavior:allow-discrete] open:details-content:h-auto"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-[22px] text-lg font-semibold transition-colors hover:text-ink-2 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span
                    className={cx(
                      'relative size-8 flex-none rounded-full bg-mist transition-[background-color,rotate,scale] duration-400 ease-spring group-hover/faq:scale-110 group-hover/faq:bg-[#e6e6ef] group-open/faq:rotate-180 group-open/faq:bg-marigold',
                      plusBar,
                      'after:rotate-90 after:transition-[rotate] after:duration-400 after:ease-spring group-open/faq:after:rotate-0',
                    )}
                    aria-hidden="true"
                  />
                </summary>
                <p className="max-w-[64ch] pr-14 pb-6 leading-[1.7] text-ink-2 max-[760px]:pr-0">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="mt-[clamp(40px,6vw,80px)] overflow-hidden rounded-t-[clamp(24px,4vw,48px)] bg-ink pt-[clamp(64px,9vw,120px)] text-[#e6e7f4] [&_:focus-visible]:outline-marigold!">
        <div className={wrap}>
          <div className="flex flex-wrap items-end justify-between gap-8 border-b border-white/14 pb-[clamp(56px,8vw,96px)]">
            <h2 className="max-w-[17ch] font-display text-[clamp(38px,5.6vw,76px)] font-extrabold leading-none tracking-[-0.03em] wdth-80 text-balance text-white">
              Your business isn&rsquo;t a template. Its website shouldn&rsquo;t be either.
            </h2>
            <Link href={START_HREF} className={button('marigold', 'lg')}>
              <RollLabel text="Start your website" />
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-10 pt-14 pb-6 max-[760px]:grid-cols-1">
            <div className="[&>p]:mt-[18px] [&>p]:max-w-[36ch] [&>p]:text-[15.5px] [&>p]:text-[#b7b9d6]">
              <Wordmark onDark />
              <p>
                Websites for small businesses, built from a conversation in English or <span lang="hi">हिंदी</span>.
              </p>
              <p className="italic">
                <span lang="hi" className="font-semibold not-italic text-marigold">
                  आकार
                </span>{' '}
                means shape.
              </p>
            </div>
            <nav aria-label="Footer" className="grid grid-cols-2 gap-8 [&_h3]:mb-3.5 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-[#8f92bd]">
              <div>
                <h3>On this page</h3>
                <a href="#how" className={footLink}>How it works</a>
                <a href="#questions" className={footLink}>The questions</a>
                <a href="#ready" className={footLink}>What you need</a>
                <a href="#faq" className={footLink}>FAQ</a>
              </div>
              <div>
                <h3>Get started</h3>
                <Link href={START_HREF} className={footLink}>Start your website</Link>
                <a href="#main" className={footLink}>Back to top</a>
              </div>
            </nav>
          </div>
        </div>

        <FooterWordmark />

        <div className={cx(wrap, 'relative flex flex-wrap justify-between gap-x-6 gap-y-2 bg-ink pt-[18px] pb-[22px] text-[13.5px] text-[#b7b9d6]')}>
          <span>© {new Date().getFullYear()} Aakaar</span>
          <span>Your words, your photos. Nothing invented.</span>
        </div>
      </footer>
    </div>
  );
}
