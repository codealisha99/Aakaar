import { ImageResponse } from 'next/og';

export const alt = 'Aakaar — Tell us about your business. We’ll build the website.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** Share preview for WhatsApp, LinkedIn, X and iMessage, in the landing page's ivory/olive look. */
export default function OpenGraphImage() {
  const grid = 'linear-gradient(to right, rgba(24,24,22,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(24,24,22,0.05) 1px, transparent 1px)';
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background: '#f7f5f0',
          backgroundImage: grid,
          backgroundSize: '64px 64px',
          color: '#181816',
          fontFamily: 'serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 34 }}>
          <div
            style={{
              width: 44,
              height: 44,
              border: '2px solid #181816',
              borderRadius: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#4a5546',
              fontSize: 28,
            }}
          >
            A
          </div>
          Aakaar
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ fontSize: 86, lineHeight: 1.02, letterSpacing: -2, maxWidth: 980 }}>
            Tell us about your business. We’ll build the website.
          </div>
          <div style={{ fontSize: 30, color: '#5c5a54', fontFamily: 'sans-serif' }}>
            Your words, your photos — designed, built and tested for you.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 28, fontSize: 24, color: '#4a5546', fontFamily: 'sans-serif' }}>
          <span>11 calm questions</span>
          <span>·</span>
          <span>English or Hindi</span>
          <span>·</span>
          <span>Type or speak</span>
        </div>
      </div>
    ),
    size
  );
}
