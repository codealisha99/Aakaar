import type { CSSProperties } from 'react';

export const eyebrow: CSSProperties = {
  fontFamily: 'var(--font-mono)',
  fontSize: 11,
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: 'var(--accent-olive)',
  margin: '0 0 10px',
};

export const surface: CSSProperties = {
  backgroundColor: 'var(--bg-elevated)',
  border: '1px solid var(--border-hairline)',
  borderRadius: 'var(--radius-lg)',
};

const buttonBase: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  minHeight: 40,
  padding: '8px 16px',
  borderRadius: 'var(--radius-sm)',
  fontFamily: 'inherit',
  fontSize: 13.5,
  fontWeight: 600,
  textDecoration: 'none',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

export const primaryButton: CSSProperties = {
  ...buttonBase,
  border: '1px solid var(--accent-olive)',
  backgroundColor: 'var(--accent-olive)',
  color: '#FAF9F6',
};

export const secondaryButton: CSSProperties = {
  ...buttonBase,
  border: '1px solid var(--border-strong)',
  backgroundColor: 'transparent',
  color: 'var(--ink-primary)',
};

export const disabledButton: CSSProperties = {
  ...buttonBase,
  border: '1px solid var(--border-hairline)',
  backgroundColor: 'var(--bg-surface)',
  color: 'var(--ink-muted)',
  cursor: 'not-allowed',
};

export const inputStyle: CSSProperties = {
  width: '100%',
  borderRadius: 'var(--radius-sm)',
  border: '1px solid var(--border-strong)',
  backgroundColor: 'var(--bg-ivory)',
  color: 'var(--ink-primary)',
  padding: '10px 12px',
  fontSize: 14,
  lineHeight: 1.5,
  fontFamily: 'inherit',
};

export const noticeText: CSSProperties = {
  margin: 0,
  fontSize: 13,
  lineHeight: 1.5,
  color: 'var(--ink-secondary)',
};

export const errorText: CSSProperties = {
  margin: 0,
  fontSize: 13,
  lineHeight: 1.5,
  color: 'var(--danger)',
};
