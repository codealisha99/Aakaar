import type { Metadata } from 'next';
import { Instrument_Serif, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import { Analytics } from '@vercel/analytics/next';
import './globals.css';

const display = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-instrument',
  display: 'swap',
});
const sans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-jakarta', display: 'swap' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', display: 'swap' });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');
const DESCRIPTION =
  'Tell us about your business in your own words — by typing, speaking, or sharing your photos — and Aakaar designs, builds and tests a website that is unmistakably yours.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'Aakaar — From Business Idea to Bespoke Website',
  description: DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: 'Aakaar',
    title: 'Tell us about your business. We’ll build the website.',
    description: DESCRIPTION,
    locale: 'en_IN',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tell us about your business. We’ll build the website.',
    description: DESCRIPTION,
  },
};

export const viewport = { themeColor: '#f7f5f0' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
