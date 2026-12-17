import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Aakaar — From Business Idea to Bespoke Website',
  description:
    'Describe your business in your own words. Aakaar turns your story, offerings, and materials into a bespoke digital presence.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
