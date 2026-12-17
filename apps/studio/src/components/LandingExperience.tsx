'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { animateLandingEntrance, observeReveals } from '../lib/motion';
import { DISCOVERY_QUESTIONS } from '../lib/questionnaire/questions';
import { AakaarBrandMark } from './AakaarBrandMark';
import { GenerationJourneyPreview } from './GenerationJourneyPreview';
import { HeroDemo } from './HeroDemo';

const REQUIRED_COUNT = DISCOVERY_QUESTIONS.filter((q) => q.required).length;

const STEPS = [
  {
    n: '01',
    title: 'Talk about your business',
    body: 'Eleven calm questions, one at a time, in English or हिंदी. Type or speak. Already have a website? We read it and fill in what we can.',
  },
  {
    n: '02',
    title: 'Show us what is real',
    body: 'Upload your logo and real photos — straight from your phone, iPhone photos included. Your website is built around them, not stock imagery.',
  },
  {
    n: '03',
    title: 'Review a finished website',
    body: 'Our agents design, build and test every page on desktop and mobile, then hand you a live preview to review.',
  },
] as const;

const READY = [
  {
    title: 'Your logo or photos',
    body: 'At least one real image is required. Shopfront, products, team, or your logo all work.',
    required: true,
    icon: 'M4 16l4.5-5 3.5 4 2.5-3L20 16M4 6h16v12H4z',
  },
  {
    title: 'What you sell',
    body: 'A few products, services or packages, with prices if you want them shown.',
    required: true,
    icon: 'M5 7h14M5 12h14M5 17h9',
  },
  {
    title: 'A way to reach you',
    body: 'A phone/WhatsApp number or an email. We only show what you give us.',
    required: true,
    icon: 'M5 5h4l2 5-2.5 1.5a11 11 0 005 5L15 14l5 2v4a1 1 0 01-1 1A16 16 0 014 6a1 1 0 011-1z',
  },
  {
    title: 'Sites you admire',
    body: 'Optional. A link or two helps us understand the feeling you are after.',
    required: false,
    icon: 'M12 4a8 8 0 100 16 8 8 0 000-16zM4 12h16M12 4c2.5 3 2.5 13 0 16M12 4c-2.5 3-2.5 13 0 16',
  },
] as const;

const FAQ = [
  {
    q: 'Do I need to know anything about design or technology?',
    a: 'No. You answer questions about your business the way you would explain it to a friend. Aakaar handles structure, design, code and testing.',
  },
  {
    q: 'Will Aakaar make things up about my business?',
    a: 'No. Your answers are preserved in your own words. We never invent your name, prices, opening hours or contact details — anything you skip is simply left out.',
  },
  {
    q: 'Why are some questions required?',
    a: `${REQUIRED_COUNT} of the ${DISCOVERY_QUESTIONS.length} questions are required because a website without them would be generic or misleading: your name, what you offer, how to reach you, and at least one real photo or logo.`,
  },
  {
    q: 'Can I answer by voice?',
    a: 'Yes. Most questions have a microphone option. You review the transcript before it is added, so nothing is saved without your approval.',
  },
  {
    q: 'Can I answer in Hindi?',
    a: 'Yes. Switch to हिंदी at the top of the questions and everything — questions, hints and voice input — works in Hindi. Mixed Hinglish is fine too.',
  },
  {
    q: 'I already have a website. Do I start from scratch?',
    a: 'No. Paste its link on the first question and we fill in what the page already says — name, description, phone, address, hours. You tick what is right before anything is used. (Instagram usually blocks automatic reading, so add those details by hand.)',
  },
  {
    q: 'Can I start on my phone and finish on my laptop?',
    a: 'Yes. Your answers are saved as you go, and “Continue on another device” gives you a private link that opens your answers anywhere, photos included.',
  },
  {
    q: 'How long does it take?',
    a: 'About six minutes for the questions. Generation then runs on its own, and you can watch each stage in the live inspector.',
  },
] as const;

export function LandingExperience() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    if (!rootRef.current) return;
    const stopEntrance = animateLandingEntrance(rootRef.current);
    const stopReveals = observeReveals(rootRef.current);
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      stopEntrance();
      stopReveals();
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <div ref={rootRef}>
      <header className={`site-nav${scrolled ? ' is-scrolled' : ''}`}>
        <div className="container site-nav-inner">
          <AakaarBrandMark />
          <nav aria-label="Primary navigation" className="site-nav-links">
            <a className="navlink" href="#how">How it works</a>
            <a className="navlink" href="#ready">What you need</a>
            <a className="navlink" href="#faq">FAQ</a>
            <Link href="/discover" className="btn btn-primary btn-sm" style={{ fontWeight: 600 }}>
              Start your website
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <div className="aakaar-grid-bg">
          <section className="container hero">
            <div>
              <div className="pill" data-gsap="hero-stagger">
                <span className="pill-dot">NEW</span>
                Bespoke websites, built from a conversation
              </div>
              <h1 className="aakaar-display" data-gsap="hero-stagger">
                Tell us about your business. <em>We&rsquo;ll build</em> the website.
              </h1>
              <p className="hero-lede" data-gsap="hero-stagger">
                No templates, no prompts, no technical decisions. Answer a few calm questions in
                your own words, share your real photos, and Aakaar designs, builds and tests a
                website that is unmistakably yours.
              </p>
              <div data-gsap="hero-stagger" style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <Link href="/discover" className="btn btn-primary btn-lg">
                  Tell us about your business <span className="arrow" aria-hidden="true">→</span>
                </Link>
                <a href="#how" className="btn btn-ghost btn-lg">
                  See how it works
                </a>
              </div>
              <div className="hero-meta" data-gsap="hero-stagger">
                <span>{DISCOVERY_QUESTIONS.length} questions</span>
                <span>Type or speak</span>
                <span lang="hi">English or हिंदी</span>
                <span>About 6 minutes</span>
              </div>
            </div>
            <div data-gsap="hero-visual">
              <HeroDemo />
            </div>
          </section>
        </div>

        <section className="section" id="how">
          <div className="container">
            <div className="section-head reveal">
              <div>
                <p className="eyebrow">How it works</p>
                <h2 className="aakaar-display">
                  Three steps. <em>Zero</em> templates.
                </h2>
              </div>
              <p>
                Most builders hand you a template and a blank page. Aakaar starts with your
                business, asks what it needs to know, and does the rest.
              </p>
            </div>
            <div className="steps">
              {STEPS.map((step, i) => (
                <article
                  key={step.n}
                  className="card step reveal"
                  style={{ transitionDelay: `${i * 90}ms` }}
                >
                  <span className="step-num">{step.n}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section" id="questions">
          <div className="container">
            <div className="section-head reveal">
              <div>
                <p className="eyebrow">Inside the conversation</p>
                <h2 className="aakaar-display">
                  Every question, <em>before</em> you begin.
                </h2>
              </div>
              <p>
                No surprises. These are the exact questions you&rsquo;ll answer. Required ones
                make sure your website is accurate; the rest make it personal.
              </p>
            </div>
            <ol className="qlist reveal" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {DISCOVERY_QUESTIONS.map((q) => (
                <li key={q.id} className="qlist-item">
                  <span className="qlist-n">{String(q.order).padStart(2, '0')}</span>
                  <span className="qlist-t">{q.title}</span>
                  <span className={`badge${q.required ? ' badge-required' : ''}`}>
                    {q.required ? 'Required' : 'Optional'}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section" aria-labelledby="journey">
          <div className="container reveal">
            <GenerationJourneyPreview />
          </div>
        </section>

        <section className="section" id="ready">
          <div className="container">
            <div className="section-head reveal">
              <div>
                <p className="eyebrow">Before you start</p>
                <h2 className="aakaar-display">
                  Have these <em>ready</em>.
                </h2>
              </div>
              <p>
                Gather these first and the questions take minutes. You can&rsquo;t finish without
                the required ones — that&rsquo;s how we keep your website honest.
              </p>
            </div>
            <div className="ready-grid">
              {READY.map((item, i) => (
                <article
                  key={item.title}
                  className="card ready-card reveal"
                  style={{ transitionDelay: `${i * 80}ms` }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                    <span className="ready-icon">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={item.icon} />
                      </svg>
                    </span>
                    <span className={`badge${item.required ? ' badge-required' : ''}`}>
                      {item.required ? 'Required' : 'Optional'}
                    </span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section" id="faq">
          <div className="container" style={{ display: 'grid', gap: 32 }}>
            <div className="section-head reveal" style={{ marginBottom: 0 }}>
              <div>
                <p className="eyebrow">Questions</p>
                <h2 className="aakaar-display">
                  Good to <em>know</em>.
                </h2>
              </div>
            </div>
            <div className="faq reveal">
              {FAQ.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section style={{ padding: '24px 0 0' }}>
          <div className="container">
            <div className="cta-band reveal">
              <h2 className="aakaar-display">
                Your business deserves <em>more</em> than a template.
              </h2>
              <Link href="/discover" className="btn btn-primary btn-lg">
                Start your website <span className="arrow" aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="container site-footer">
        <AakaarBrandMark compact />
        <span>Your words, your photos, your website. Nothing invented.</span>
      </footer>
    </div>
  );
}
