import type { Metadata } from 'next';
import Link from 'next/link';
import { Command } from '../../../components/dev/bits';
import { callout } from '../../../components/dev/classes';
import { DevShell } from '../../../components/dev/DevShell';
import { GenerationInspector } from '../../../components/GenerationInspector';
import { fetchGenerationInspection, type GenerationInspectionPayload } from '../../../lib/inspector-types';

export const metadata: Metadata = { title: 'Generation details — Aakaar developer console' };

export const dynamic = 'force-dynamic';

export default async function GenerationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

  let data: GenerationInspectionPayload | null = null;
  let error: string | null = null;
  try {
    data = await fetchGenerationInspection(apiUrl, id);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  return (
    <DevShell apiUrl={apiUrl} apiReachable={data !== null || undefined}>
      {data ? (
        <GenerationInspector data={data} apiUrl={apiUrl} />
      ) : (
        <div className={callout} role="alert">
          <strong>Couldn&rsquo;t load generation {id}.</strong>
          <p>{error}. Check the API is running at {apiUrl}, then refresh.</p>
          <Command cmd="pnpm dev:api" />
          <p>
            <Link href="/studio" className="underline">
              Back to generations
            </Link>
          </p>
        </div>
      )}
    </DevShell>
  );
}
