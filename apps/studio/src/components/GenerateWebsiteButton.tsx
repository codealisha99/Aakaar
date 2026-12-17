'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { API_URL } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import type { NormalizationResult } from '../lib/questionnaire/business-spec-mapper';


const FIELD_LABELS: Record<string, string> = {
  businessName: 'business name',
  industry: 'industry',
  description: 'description',
  targetAudience: 'audience',
  brandTone: 'brand tone',
  productsOrServices: 'products or services',
};

/** Hands the confirmed discovery profile to the generation pipeline and opens the live inspector. */
export function GenerateWebsiteButton({
  normalization,
  onStarted,
}: {
  normalization: NormalizationResult | null;
  /** Called once the build has been accepted, e.g. to clear the saved discovery draft. */
  onStarted?: () => void;
}) {
  const router = useRouter();
  const { t } = useLocale();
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
      onStarted?.();
      router.push(`/sites/${payload.generationId}`);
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
        className="btn btn-primary btn-lg"
        data-testid="generate-website"
      >
        {submitting ? t.generate.starting : t.generate.build} <span className="arrow" aria-hidden="true">→</span>
      </button>
      {!ready && missing && (
        <p style={{ margin: '8px 0 0', fontSize: 13, color: 'var(--ink-secondary)' }}>
          {t.generate.stillNeeded(missing)}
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
