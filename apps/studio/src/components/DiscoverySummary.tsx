'use client';

import { useEffect, useState } from 'react';
import type { NormalizationResult } from '../lib/questionnaire/business-spec-mapper';
import type { QuestionAnswer, QuestionnaireState } from '../lib/questionnaire/questionnaire-state';
import { DISCOVERY_QUESTIONS, type DiscoveryQuestion } from '../lib/questionnaire/questions';
import { GenerateWebsiteButton } from './GenerateWebsiteButton';

interface DiscoverySummaryProps {
  state: QuestionnaireState;
  normalization: NormalizationResult | null;
  onEdit: (index: number) => void;
  onBack: () => void;
  onGenerationStarted?: () => void;
}

function describeAnswer(q: DiscoveryQuestion, ans: QuestionAnswer | undefined): string[] {
  if (!ans) return [];
  const lines: string[] = [];
  if (ans.identity?.businessName) {
    lines.push(`${ans.identity.businessName}${ans.identity.industry ? ` · ${ans.identity.industry}` : ''}`);
  }
  if (ans.selectedOptions?.length && q.options) {
    lines.push(ans.selectedOptions.map((id) => q.options!.find((o) => o.id === id)?.label ?? id).join(', '));
  }
  const offerings = (ans.offerings ?? []).filter((o) => o.name.trim());
  if (offerings.length) {
    lines.push(offerings.map((o) => `${o.name}${o.price ? ` (${o.price})` : ''}`).join(', '));
  }
  if (ans.contact) {
    const c = [ans.contact.phone, ans.contact.email, ans.contact.location, ans.contact.hoursNote, ans.contact.websiteOrSocial]
      .map((v) => v?.trim())
      .filter(Boolean);
    if (c.length) lines.push(c.join(' · '));
  }
  if (ans.files?.length) {
    const images = ans.files.filter((f) => f.category === 'image').length;
    const others = ans.files.length - images;
    lines.push(
      `${images} photo${images === 1 ? '' : 's'}${others ? ` and ${others} other file${others === 1 ? '' : 's'}` : ''}: ${ans.files.map((f) => f.name).join(', ')}`
    );
  }
  if (ans.links?.length) lines.push(ans.links.join(', '));
  if (ans.text?.trim()) lines.push(ans.text.trim());
  return lines;
}

export function DiscoverySummary({ state, normalization, onEdit, onBack, onGenerationStarted }: DiscoverySummaryProps) {
  const identity = state.answers.q_business_identity?.identity;
  const photos = (state.answers.q_business_materials?.files ?? []).filter((f) => f.category === 'image' && f.file);

  return (
    <section data-testid="questionnaire-summary" aria-labelledby="summary-heading">
      <p className="eyebrow">Review · everything in your words</p>
      <h1 id="summary-heading" className="aakaar-display" style={{ fontSize: 'clamp(36px, 5vw, 56px)', margin: '0 0 14px' }}>
        {identity?.businessName ? (
          <>
            Here&rsquo;s <em>{identity.businessName}</em>, as you described it.
          </>
        ) : (
          'Here’s your business, as you described it.'
        )}
      </h1>
      <p className="disc-desc">
        Nothing has been rewritten or invented. Check each answer, edit anything that isn&rsquo;t
        right, then start your build.
      </p>

      {photos.length > 0 && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 24, overflowX: 'auto' }}>
          {photos.slice(0, 6).map((f) => (
            <SummaryThumb key={f.id} file={f.file!} name={f.name} />
          ))}
        </div>
      )}

      <div className="card" style={{ overflow: 'hidden', marginBottom: 28 }}>
        {DISCOVERY_QUESTIONS.map((q, idx) => {
          const lines = describeAnswer(q, state.answers[q.id]);
          const skipped = state.skippedIds.includes(q.id);
          return (
            <div
              key={q.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '36px minmax(0,1fr) auto',
                gap: 12,
                padding: '18px 20px',
                borderTop: idx === 0 ? 'none' : '1px solid var(--border-hairline)',
              }}
            >
              <span className="aakaar-mono" style={{ fontSize: 12, color: 'var(--ink-muted)', paddingTop: 2 }}>
                {String(q.order).padStart(2, '0')}
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginBottom: 4 }}>{q.section}</div>
                <div
                  style={{
                    fontSize: 15,
                    lineHeight: 1.55,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    color: lines.length ? 'var(--ink-primary)' : 'var(--ink-muted)',
                  }}
                >
                  {lines.length ? lines.join('\n') : skipped ? 'Skipped — we’ll leave this out' : 'Not provided'}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onEdit(idx)} aria-label={`Edit: ${q.title}`}>
                Edit
              </button>
            </div>
          );
        })}
      </div>

      <GenerateWebsiteButton normalization={normalization} onStarted={onGenerationStarted} />

      <button type="button" className="btn btn-text" onClick={onBack}>
        ← Back to last question
      </button>
    </section>
  );
}

function SummaryThumb({ file, name }: { file: File; name: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 12, border: '1px solid var(--border-hairline)', flexShrink: 0 }}
    />
  );
}
