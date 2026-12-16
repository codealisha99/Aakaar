import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Aakaar Studio — Agentic Website Generation Foundation',
  description: 'Control plane for Aakaar AI-native website generation.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: 0, background: '#0b0d12', color: '#f4f6fb' }}>
        {children}
      </body>
    </html>
  );
}
