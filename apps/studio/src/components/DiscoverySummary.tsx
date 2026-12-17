'use client';

import { useEffect, useState } from 'react';
import { type Dictionary, useLocale } from '../lib/i18n';
import type { NormalizationResult } from '../lib/questionnaire/business-spec-mapper';
import {
  type QuestionAnswer,
  type QuestionnaireState,
  type UploadedMaterialItem,
  usableImages,
} from '../lib/questionnaire/questionnaire-state';
import { DISCOVERY_QUESTIONS, type DiscoveryQuestion } from '../lib/questionnaire/questions';
import { localizeQuestion } from '../lib/questionnaire/questions-hi';
import { GenerateWebsiteButton } from './GenerateWebsiteButton';
import { button, card, cx, display, eyebrow } from './ui';

interface DiscoverySummaryProps {
  state: QuestionnaireState;
  normalization: NormalizationResult | null;
  onEdit: (index: number) => void;
  onBack: () => void;
  onGenerationStarted?: () => void;
}

function describeAnswer(q: DiscoveryQuestion, ans: QuestionAnswer | undefined, t: Dictionary): string[] {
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
  const uploaded = (ans.files ?? []).filter((f) => f.uploadStatus === 'uploaded');
  if (uploaded.length) {
    const images = uploaded.filter((f) => f.category === 'image');
    lines.push(
      `${t.summary.files(images.length, uploaded.length - images.length)}: ${uploaded
        .map((f) => (f.role === 'logo' ? `${f.name} (${t.materials.isLogo})` : f.name))
        .join(', ')}`
    );
  }
  if (ans.links?.length) lines.push(ans.links.join(', '));
  if (ans.text?.trim()) lines.push(ans.text.trim());
  return lines;
}

export function DiscoverySummary({ state, normalization, onEdit, onBack, onGenerationStarted }: DiscoverySummaryProps) {
  const { locale, t } = useLocale();
  const identity = state.answers.q_business_identity?.identity;
  const photos = usableImages(state.answers.q_business_materials?.files);

  return (
    <section data-testid="questionnaire-summary" aria-labelledby="summary-heading">
      <p className={eyebrow}>{t.summary.eyebrow}</p>
      <h1 id="summary-heading" className={cx(display, 'mb-3.5 text-[clamp(36px,5vw,56px)]')}>
        {identity?.businessName ? (
          <>
            {t.summary.titleBefore}
            <em>{identity.businessName}</em>
            {t.summary.titleAfter}
          </>
        ) : (
          t.summary.titleGeneric
        )}
      </h1>
      <p className="mb-[30px] max-w-[60ch] text-[16.5px] leading-[1.65] text-ink-2">{t.summary.body}</p>

      {photos.length > 0 && (
        <div className="mb-6 flex gap-2 overflow-x-auto">
          {photos.slice(0, 6).map((f) => (
            <SummaryThumb key={f.id} item={f} />
          ))}
        </div>
      )}

      <div className={cx(card, 'mb-7 divide-y divide-line overflow-hidden')}>
        {DISCOVERY_QUESTIONS.map((raw, idx) => {
          const q = localizeQuestion(raw, locale);
          const lines = describeAnswer(q, state.answers[q.id], t);
          const skipped = state.skippedIds.includes(q.id);
          return (
            <div key={q.id} className="grid grid-cols-[36px_minmax(0,1fr)_auto] gap-3 px-5 py-[18px]">
              <span className="pt-0.5 font-mono text-xs text-ink-muted">
                {String(q.order).padStart(2, '0')}
              </span>
              <div className="min-w-0">
                <div className="mb-1 text-[12.5px] text-ink-muted">{q.section}</div>
                <div
                  className={cx(
                    'whitespace-pre-wrap text-[15px] leading-[1.55] wrap-anywhere',
                    lines.length ? 'text-ink' : 'text-ink-muted',
                  )}
                >
                  {lines.length ? lines.join('\n') : skipped ? t.summary.skipped : t.summary.notProvided}
                </div>
              </div>
              <button type="button" className={button('ghost', 'sm')} onClick={() => onEdit(idx)} aria-label={t.summary.editLabel(q.title)}>
                {t.summary.edit}
              </button>
            </div>
          );
        })}
      </div>

      <GenerateWebsiteButton normalization={normalization} onStarted={onGenerationStarted} />

      <button type="button" className={button('text')} onClick={onBack}>
        {t.summary.back}
      </button>
    </section>
  );
}

/** Local bytes when this browser has them, otherwise the uploaded copy (e.g. a draft opened on another device). */
function SummaryThumb({ item }: { item: UploadedMaterialItem }) {
  const [src, setSrc] = useState(item.file ? '' : item.url ?? '');
  useEffect(() => {
    if (!item.file) return;
    const url = URL.createObjectURL(item.file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [item.file]);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={item.name}
      className="size-24 shrink-0 rounded-[12px] border border-line object-cover"
    />
  );
}
