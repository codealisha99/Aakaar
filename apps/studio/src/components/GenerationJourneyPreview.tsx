'use client';

const ARCHITECTURE_STAGES = [
  {
    index: '01',
    title: 'Understanding the business',
    detail: 'Your words, story, offerings, and materials are organized with clear provenance.',
  },
  {
    index: '02',
    title: 'Establishing its identity',
    detail: 'Tone, positioning, and customer journey are distilled without inventing facts.',
  },
  {
    index: '03',
    title: 'Designing its visual system',
    detail: 'Typography, spacing, colour tokens, and page structure take shape.',
  },
  {
    index: '04',
    title: 'Building its pages',
    detail: 'Clean, responsive pages and interactions are constructed in an isolated workspace.',
  },
  {
    index: '05',
    title: 'Testing the website',
    detail: 'Desktop and mobile layouts, links, and accessibility are checked automatically.',
  },
  {
    index: '06',
    title: 'Preparing the final preview',
    detail: 'A complete, inspectable digital presence ready for your review.',
  },
] as const;

export function GenerationJourneyPreview() {
  return (
    <section
      aria-label="How Aakaar turns your answers into a website"
      style={{
        borderTop: '1px solid var(--border-hairline)',
        paddingTop: 56,
        paddingBottom: 64,
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 16,
          marginBottom: 36,
        }}
      >
        <div>
          <p
            className="aakaar-mono"
            style={{
              fontSize: 11,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: 'var(--ink-muted)',
              margin: '0 0 8px 0',
            }}
          >
            Architectural Process
          </p>
          <h2
            className="aakaar-display"
            style={{
              fontSize: 'clamp(28px, 3.6vw, 40px)',
              margin: 0,
              color: 'var(--ink-primary)',
            }}
          >
            From your answers to a realized website.
          </h2>
        </div>
        <p
          style={{
            margin: 0,
            maxWidth: 380,
            fontSize: 14,
            lineHeight: 1.6,
            color: 'var(--ink-secondary)',
          }}
        >
          You never have to write prompts or pick templates. Every stage builds directly on what
          you share.
        </p>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: 1,
          backgroundColor: 'var(--border-hairline)',
          border: '1px solid var(--border-hairline)',
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
        }}
      >
        {ARCHITECTURE_STAGES.map((stage) => (
          <div
            key={stage.index}
            data-gsap="wireframe-block"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              padding: '24px 22px',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <span
              className="aakaar-mono"
              style={{
                fontSize: 11,
                color: 'var(--accent-olive)',
                letterSpacing: '0.08em',
              }}
            >
              {stage.index}
            </span>
            <h3
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 600,
                color: 'var(--ink-primary)',
                letterSpacing: '-0.01em',
              }}
            >
              {stage.title}
            </h3>
            <p
              style={{
                margin: 0,
                fontSize: 13.5,
                lineHeight: 1.55,
                color: 'var(--ink-secondary)',
              }}
            >
              {stage.detail}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
