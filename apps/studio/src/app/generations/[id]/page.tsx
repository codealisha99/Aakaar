import { GenerationInspector } from '../../../components/GenerationInspector';
import { fetchGenerationInspection } from '../../../lib/inspector-types';

export const dynamic = 'force-dynamic';

export default async function GenerationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

  try {
    const data = await fetchGenerationInspection(apiUrl, id);
    return <GenerationInspector data={data} apiUrl={apiUrl} />;
  } catch (error) {
    return (
      <main style={{ maxWidth: 800, margin: '0 auto', padding: '48px 24px' }}>
        <a href="/studio" style={{ color: '#f7b32b', textDecoration: 'none' }}>
          ← Back to Generations
        </a>
        <h1>Unable to load generation {id}</h1>
        <p style={{ color: '#fca5a5' }}>
          {error instanceof Error ? error.message : String(error)}
        </p>
        <p style={{ color: '#a9abcf' }}>
          Ensure the Aakaar API is running at <code>{apiUrl}</code> (<code>pnpm dev:api</code>).
        </p>
      </main>
    );
  }
}
