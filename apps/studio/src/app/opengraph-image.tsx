import { ImageResponse } from 'next/og';

export const alt = 'Aakaar: Tell us about your business. We’ll build its website.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const INK = '#1b1e4f';
const MARIGOLD = '#f7b32b';

/** Share preview for WhatsApp, LinkedIn, X and iMessage, in the landing page's indigo/marigold look. */
export default function OpenGraphImage() {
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
          background: '#ffffff',
          color: INK,
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 36, fontWeight: 800 }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 12,
              background: INK,
              color: MARIGOLD,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 30,
            }}
          >
            A
          </div>
          Aakaar
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 84, fontWeight: 800, lineHeight: 1.02, letterSpacing: -3 }}>
          <span>Tell us about your</span>
          <span style={{ display: 'flex' }}>
            <span style={{ background: `linear-gradient(transparent 62%, ${MARIGOLD} 62%, ${MARIGOLD} 92%, transparent 92%)` }}>
              business.
            </span>
          </span>
          <span style={{ color: '#4d5078' }}>We’ll build its website.</span>
        </div>
        <div style={{ display: 'flex', fontSize: 26, color: '#4d5078' }}>
          11 plain questions, typed or spoken, in English or Hindi.
        </div>
      </div>
    ),
    size
  );
}
