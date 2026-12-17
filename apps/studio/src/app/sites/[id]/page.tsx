import type { Metadata } from 'next';
import { SiteWorkspace } from '../../../components/site-workspace/SiteWorkspace';

export const metadata: Metadata = { title: 'Your website — Aakaar' };

export default async function SitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // key forces a fresh workspace (and fresh polling state) when navigating between versions.
  return <SiteWorkspace key={id} generationId={id} />;
}
