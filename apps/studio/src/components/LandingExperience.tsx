'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { animateLandingEntrance } from '../lib/motion';
import { AakaarBrandMark } from './AakaarBrandMark';
import { GenerationJourneyPreview } from './GenerationJourneyPreview';

export function LandingExperience() {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!rootRef.current) return;
    return animateLandingEntrance(rootRef.current);
  }, []);

  return (
    <div
      ref={rootRef}
      className="aakaar-grid-bg"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top navigation */}
      <header
        style={{
          borderBottom: '1px solid var(--border-hairline)',
          backgroundColor: 'rgba(247, 245, 240, 0.9)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <div
          style={{
            maxWidth: 1100,
            margin: '0 auto',
            padding: '18px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <AakaarBrandMark />
          <nav
            aria-label="Primary navigation"
            style={{ display: 'flex', alignItems: 'center', gap: 20 }}
          >
            <Link
              href="/studio"
              className="aakaar-focus-ring"
              style={{
                fontSize: 13.5,
                color: 'var(--ink-secondary)',
                textDecoration: 'none',
              }}
            >
              Studio
            </Link>
            <Link
              href="/discover"
              className="aakaar-focus-ring"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                minHeight: 40,
                padding: '8px 16px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--accent-olive)',
                color: '#FAF9F6',
                fontSize: 13.5,
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              Begin discovery
            </Link>
          </nav>
        </div>
      </header>

      {/* Main editorial hero */}
      <main style={{ maxWidth: 1100, width: '100%', margin: '0 auto', padding: '0 24px', flex: 1 }}>
        <section
          style={{
            paddingTop: 'clamp(48px, 8vw, 96px)',
            paddingBottom: 'clamp(48px, 7vw, 84px)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 48,
            alignItems: 'center',
          }}
        >
          <div>
            <p
              data-gsap="hero-stagger"
              className="aakaar-mono"
              style={{
                fontSize: 11.5,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: 'var(--accent-olive)',
                margin: '0 0 18px 0',
              }}
            >
              AI-Native Digital Craftsmanship
            </p>
            <h1
              data-gsap="hero-stagger"
              className="aakaar-display"
              style={{
                fontSize: 'clamp(40px, 6vw, 66px)',
                margin: '0 0 22px 0',
                color: 'var(--ink-primary)',
              }}
            >
              From a business idea to a fully realized digital presence.
            </h1>
            <p
              data-gsap="hero-stagger"
              style={{
                fontSize: 17.5,
                lineHeight: 1.65,
                color: 'var(--ink-secondary)',
                margin: '0 0 32px 0',
                maxWidth: '50ch',
              }}
            >
              No templates, no prompts, and no technical jargon. Simply tell Aakaar about your
              business in your own words — by typing, speaking, or sharing your materials — and
              we handle the understanding, design, and construction.
            </p>

            <div
              data-gsap="hero-stagger"
              style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}
            >
              <Link
                href="/discover"
                className="aakaar-focus-ring"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 10,
                  minHeight: 48,
                  padding: '12px 26px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--accent-olive)',
                  color: '#FAF9F6',
                  fontSize: 15.5,
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                Tell us about your business
                <span aria-hidden="true">→</span>
              </Link>
              <span style={{ fontSize: 13.5, color: 'var(--ink-muted)' }}>
                10 calm questions • Voice or text • Takes ~4 minutes
              </span>
            </div>
          </div>

          {/* Subtle architectural blueprint motif */}
          <div
            aria-hidden="true"
            style={{
              border: '1px solid var(--border-hairline)',
              borderRadius: 'var(--radius-lg)',
              backgroundColor: 'var(--bg-elevated)',
              padding: 24,
            }}
          >
            <svg
              viewBox="0 0 420 290"
              style={{ width: '100%', height: 'auto', display: 'block' }}
              fill="none"
            >
              <rect
                x="16"
                y="16"
                width="388"
                height="258"
                rx="8"
                stroke="rgba(24,24,22,0.16)"
                strokeWidth="1"
              />
              <line
                data-gsap="blueprint-line"
                x1="16"
                y1="54"
                x2="404"
                y2="54"
                stroke="rgba(24,24,22,0.14)"
                strokeDasharray="400"
              />
              <line
                data-gsap="blueprint-line"
                x1="146"
                y1="54"
                x2="146"
                y2="274"
                stroke="rgba(24,24,22,0.1)"
                strokeDasharray="400"
              />
              <circle cx="36" cy="35" r="4" fill="var(--accent-olive)" />
              <rect x="52" y="31" width="64" height="8" rx="2" fill="rgba(24,24,22,0.14)" />
              <rect
                data-gsap="wireframe-block"
                x="32"
                y="74"
                width="98"
                height="48"
                rx="4"
                stroke="var(--accent-olive)"
                strokeWidth="1.2"
                fill="var(--accent-olive-soft)"
              />
              <rect
                data-gsap="wireframe-block"
                x="32"
                y="136"
                width="98"
                height="120"
                rx="4"
                stroke="rgba(24,24,22,0.14)"
              />
              <rect
                data-gsap="wireframe-block"
                x="166"
                y="74"
                width="218"
                height="72"
                rx="4"
                stroke="rgba(24,24,22,0.18)"
              />
              <rect
                data-gsap="wireframe-block"
                x="166"
                y="162"
                width="102"
                height="94"
                rx="4"
                stroke="rgba(24,24,22,0.14)"
              />
              <rect
                data-gsap="wireframe-block"
                x="282"
                y="162"
                width="102"
                height="94"
                rx="4"
                stroke="rgba(24,24,22,0.14)"
              />
            </svg>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                marginTop: 12,
                fontSize: 11.5,
                color: 'var(--ink-muted)',
              }}
              className="aakaar-mono"
            >
              <span>BUSINESS DISCOVERY</span>
              <span>BESPOKE STRUCTURE</span>
            </div>
          </div>
        </section>

        <GenerationJourneyPreview />
      </main>
    </div>
  );
}
