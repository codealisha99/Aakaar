import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Analytics } from '@vercel/analytics/next';
import { fontVars } from './fonts';
import './globals.css';

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.NODE_ENV === 'production' ? 'https://aakaarstudio.vercel.app' : 'http://localhost:3000');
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

export const viewport = { themeColor: '#fafafc' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={fontVars}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
