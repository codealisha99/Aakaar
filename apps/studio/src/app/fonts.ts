import { Anybody, Hanken_Grotesk, JetBrains_Mono, Mukta } from 'next/font/google';

// Anybody's width axis is the brand idea: Aakaar means "shape", so the type changes shape.
export const displayFont = Anybody({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-anybody',
  display: 'swap',
});

export const bodyFont = Hanken_Grotesk({
  subsets: ['latin'],
  variable: '--font-hanken',
  display: 'swap',
});

export const devaFont = Mukta({
  subsets: ['devanagari', 'latin'],
  weight: ['400', '600', '700'],
  variable: '--font-mukta',
  display: 'swap',
});

// Monospace only for code-like values (hex colours, generation ids, file paths).
export const monoFont = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', display: 'swap' });

export const fontVars = `${displayFont.variable} ${bodyFont.variable} ${devaFont.variable} ${monoFont.variable}`;
