'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { NormalizationResult } from '../lib/questionnaire/business-spec-mapper';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8787';

const FIELD_LABELS: Record<string, string> = {
  businessName: 'business name',
  industry: 'industry',
  description: 'description',
  targetAudience: 'audience',
  brandTone: 'brand tone',
  productsOrServices: 'products or services',
};

/** Hands the confirmed discovery profile to the generation pipeline and opens the live inspector. */
export function GenerateWebsiteButton({ normalization }: { normalization: NormalizationResult | null }) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = Boolean(normalization?.ready);

  const generate = async () => {
    if (!normalization?.ready) return;
    setSubmitting(true);
    setError(null);
    try {
      const spec = normalization.businessSpec;
      const res = await fetch(`${API_URL}/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectName: spec.businessName,
          goal: `Build a website for ${spec.businessName}`,
          businessSpec: spec,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.generationId) {
        throw new Error(payload?.message ?? `The generation service returned HTTP ${res.status}.`);
      }
      router.push(`/generations/${payload.generationId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start generation. Please try again.');
      setSubmitting(false);
    }
  };

  const missing =
    normalization && !normalization.ready
      ? normalization.missingFields.map((f) => FIELD_LABELS[f] ?? f).join(', ')
      : '';

  return (
    <div style={{ marginBottom: 20 }}>
      <button
        type="button"
        onClick={generate}
        disabled={!ready || submitting}
        className="aakaar-focus-ring"
        data-testid="generate-website"
        style={{
          minHeight: 48,
          padding: '12px 22px',
          borderRadius: 'var(--radius-sm)',
          border: 'none',
          backgroundColor: ready ? 'var(--ink-primary)' : 'var(--bg-surface)',
          color: ready ? 'var(--bg-ivory)' : 'var(--ink-muted)',
          fontSize: 15,
          fontWeight: 600,
          cursor: ready && !submitting ? 'pointer' : 'not-allowed',
        }}
      >
        {submitting ? 'Starting your build…' : 'Generate my website'}
      </button>
      {!ready && missing && (
        <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--ink-secondary)' }}>
          Confirm {missing} above to continue.
        </p>
      )}
      {error && (
        <p role="alert" style={{ margin: '8px 0 0', fontSize: 13, color: '#b42318' }}>
          {error}
        </p>
      )}
    </div>
  );
}
