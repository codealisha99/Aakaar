import Link from 'next/link';
import { DISCOVERY_QUESTIONS } from '../lib/questionnaire/questions';
import { FAQ, JOURNEY, READY, STEPS } from './landing/content';
import { FooterWordmark } from './landing/FooterWordmark';
import { Hero } from './landing/Hero';
import { RollLabel } from './landing/RollLabel';
import { SiteHeader } from './landing/SiteHeader';
import { Wordmark } from './landing/Wordmark';
// Order matters: landing.css holds the responsive overrides for all three.
import './landing/chrome.css';
import './landing/footer.css';
import './landing/landing.css';

export function LandingExperience() {
  return (
    <div className="lp">
      <a href="#main" className="lp-skip">Skip to content</a>
      <SiteHeader />

      <main id="main">
        <Hero />

        <section className="lp-section lp-wrap" id="how" aria-labelledby="how-title">
          <div className="lp-head">
            <h2 id="how-title" className="lp-h2">From a conversation to a website.</h2>
            <p>Most builders hand you a template and a blank page. Aakaar starts with your business, asks what it needs to know, and does the rest.</p>
          </div>
          <ol className="lp-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="lp-step">
                <span className="lp-step-n" aria-hidden="true">{i + 1}</span>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="lp-section lp-wrap" id="questions" aria-labelledby="q-title">
          <div className="lp-head">
            <h2 id="q-title" className="lp-h2">Every question, before you begin.</h2>
            <p>
              No surprises. These are the exact questions you&rsquo;ll answer.{' '}
              <span className="lp-req-key"><i aria-hidden="true" /> Marked ones are needed</span> so your website is accurate; the rest make it personal.
            </p>
          </div>
          <ol className="lp-qlist">
            {DISCOVERY_QUESTIONS.map((q) => (
              <li key={q.id}>
                <span className="lp-qlist-n">{q.order}</span>
                <span>{q.title}</span>
                {q.required ? <span className="lp-req" title="Required"><span className="lp-sr">Required</span></span> : <span />}
              </li>
            ))}
          </ol>
        </section>

        <section className="lp-section lp-journey-section" aria-labelledby="journey-title">
          <div className="lp-wrap">
            <div className="lp-head">
              <h2 id="journey-title" className="lp-h2">What happens after you finish.</h2>
              <p>You never write prompts or pick templates. Each stage builds on what you shared, and you can watch it happen.</p>
            </div>
            <ol className="lp-journey">
              {JOURNEY.map((j) => (
                <li key={j.title}>
                  <span className="lp-journey-dot" aria-hidden="true" />
                  <h3>{j.title}</h3>
                  <p>{j.detail}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-section lp-wrap" id="ready" aria-labelledby="ready-title">
          <div className="lp-head">
            <h2 id="ready-title" className="lp-h2">Have these ready.</h2>
            <p>Gather these first and the questions take minutes. Tick them off as you go. You can&rsquo;t finish without the required ones; that&rsquo;s how we keep your website honest.</p>
          </div>
          <div className="lp-ready">
            <ul className="lp-checklist">
              {READY.map((r) => (
                <li key={r.title}>
                  <label>
                    <input type="checkbox" data-required={r.required || undefined} />
                    <span className="lp-box" aria-hidden="true">
                      <svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" /></svg>
                    </span>
                    <span className="lp-check-text">
                      <strong>{r.title}</strong>
                      <span className="lp-check-tag">{r.required ? 'Required' : 'Optional'}</span>
                      <span className="lp-check-body">{r.body}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="lp-ready-done" role="status">
              <span>You have everything you need.</span>
              <Link href="/discover" className="lp-btn lp-btn--primary">
                <RollLabel text="Start your website" />
              </Link>
            </div>
          </div>
        </section>

        <section className="lp-section lp-wrap lp-faq-section" id="faq" aria-labelledby="faq-title">
          <div className="lp-faq-side">
            <h2 id="faq-title" className="lp-h2">Good to know.</h2>
            <p>Still unsure about something? The first question takes ten seconds, and you can leave any time. Your answers stay saved.</p>
          </div>
          <div className="lp-faq">
            {FAQ.map((f) => (
              <details key={f.q}>
                <summary>
                  {f.q}
                  <span className="lp-plus" aria-hidden="true" />
                </summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <div className="lp-cta">
            <h2 className="lp-cta-title">Your business isn&rsquo;t a template. Its website shouldn&rsquo;t be either.</h2>
            <Link href="/discover" className="lp-btn lp-btn--marigold lp-btn--lg">
              <RollLabel text="Start your website" />
            </Link>
          </div>

          <div className="lp-foot-cols">
            <div className="lp-foot-brand">
              <Wordmark onDark />
              <p>
                Websites for small businesses, built from a conversation in English or <span lang="hi">हिंदी</span>.
              </p>
              <p className="lp-foot-meaning">
                <span lang="hi">आकार</span> means shape.
              </p>
            </div>
            <nav aria-label="Footer" className="lp-foot-nav">
              <div>
                <h3>On this page</h3>
                <a href="#how">How it works</a>
                <a href="#questions">The questions</a>
                <a href="#ready">What you need</a>
                <a href="#faq">FAQ</a>
              </div>
              <div>
                <h3>Get started</h3>
                <Link href="/discover">Start your website</Link>
                <a href="#main">Back to top</a>
              </div>
            </nav>
          </div>
        </div>

        <FooterWordmark />

        <div className="lp-wrap lp-foot-base">
          <span>© {new Date().getFullYear()} Aakaar</span>
          <span>Your words, your photos. Nothing invented.</span>
        </div>
      </footer>
    </div>
  );
}
