'use client';

import { useEffect, type KeyboardEvent } from 'react';
import { useLocale } from '../lib/i18n';
import {
  isValidEmail,
  isValidPhone,
  type ContactDetailsAnswer,
  type OfferingItem,
  type QuestionAnswer,
  type UploadedMaterialItem,
} from '../lib/questionnaire/questionnaire-state';
import type { DiscoveryQuestion } from '../lib/questionnaire/questions';
import type { TranscriptionService } from '../lib/questionnaire/transcription-service';
import { FollowUpHints } from './FollowUpHints';
import { LinkAdder, MaterialUploadPanel } from './MaterialUploadPanel';
import { VoiceRecorderPanel } from './VoiceRecorderPanel';
import { type ConfirmedImport, WebsiteImport } from './WebsiteImport';

interface QuestionInputsProps {
  /** Already localized for display. */
  question: DiscoveryQuestion;
  answer: QuestionAnswer | undefined;
  onChange: (partial: Partial<QuestionAnswer>) => void;
  onPatchFile: (fileId: string, patch: Partial<UploadedMaterialItem>) => void;
  /** Applies owner-confirmed details from their existing website; returns how many answers changed. */
  onImport: (details: ConfirmedImport) => number;
  /** True once the owner tried to continue: highlights the fields that still need attention. */
  showErrors: boolean;
  business: { name?: string; industry?: string };
  transcriptionService?: TranscriptionService;
}

const INDUSTRY_SUGGESTIONS = [
  'Bakery', 'Café', 'Restaurant', 'Dental clinic', 'Medical clinic', 'Salon & spa', 'Fitness studio',
  'Interior design studio', 'Architecture firm', 'Boutique / clothing store', 'Jewellery', 'Photography',
  'Tuition & coaching', 'Law firm', 'Accounting & tax', 'Real estate', 'Event planning', 'Organic grocery',
  'Handicrafts', 'Travel agency', 'Consulting',
];

/** Written answers where a follow-up hint can add useful specifics. */
const HINTED_QUESTIONS = new Set(['q_business_overview', 'q_unique_value', 'q_brand_story']);

const newOffering = (): OfferingItem => ({
  id: `off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  price: '',
  description: '',
});

function ChoiceGrid({
  question,
  selected,
  onToggle,
}: {
  question: DiscoveryQuestion;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div className="choice-grid" role="group" aria-label={question.title}>
      {(question.options ?? []).map((opt) => {
        const isOn = selected.includes(opt.id);
        return (
          <button key={opt.id} type="button" className="choice" aria-pressed={isOn} onClick={() => onToggle(opt.id)}>
            <span className="choice-title">{opt.label}</span>
            {opt.hint && <span className="choice-hint">{opt.hint}</span>}
            <span className="choice-check" aria-hidden="true">
              {isOn ? '✓' : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function OfferingsEditor({
  answer,
  onChange,
  showErrors,
}: {
  answer: QuestionAnswer | undefined;
  onChange: (partial: Partial<QuestionAnswer>) => void;
  showErrors: boolean;
}) {
  const { t } = useLocale();
  const rows = answer?.offerings ?? [];

  // Start with one empty row so the owner can type immediately.
  useEffect(() => {
    if (rows.length === 0) onChange({ offerings: [newOffering()] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (id: string, patch: Partial<OfferingItem>) =>
    onChange({ offerings: rows.map((row) => (row.id === id ? { ...row, ...patch } : row)) });
  const remove = (id: string) => onChange({ offerings: rows.filter((row) => row.id !== id) });
  const add = () => onChange({ offerings: [...rows, newOffering()] });

  const onNameKey = (e: KeyboardEvent<HTMLInputElement>, isLast: boolean) => {
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      if (isLast) add();
    }
  };

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {rows.map((item, idx) => {
        const nameMissing =
          showErrors && !item.name.trim() && (idx === 0 || Boolean(item.price?.trim() || item.description?.trim()));
        return (
          <div key={item.id} className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="badge">{t.offerings.item(idx + 1)}</span>
              {rows.length > 1 && (
                <button type="button" className="btn btn-text btn-sm" onClick={() => remove(item.id)}>
                  {t.offerings.remove}
                </button>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)', gap: 10 }}>
              <input
                className="field"
                aria-label={`Product or service ${idx + 1} name`}
                aria-invalid={nameMissing || undefined}
                value={item.name}
                onChange={(e) => update(item.id, { name: e.target.value })}
                onKeyDown={(e) => onNameKey(e, idx === rows.length - 1)}
                placeholder={t.offerings.namePh}
              />
              <input
                className="field"
                aria-label={`Product or service ${idx + 1} price`}
                value={item.price ?? ''}
                onChange={(e) => update(item.id, { price: e.target.value })}
                placeholder={t.offerings.pricePh}
              />
            </div>
            <input
              className="field"
              aria-label={`Product or service ${idx + 1} description`}
              value={item.description ?? ''}
              onChange={(e) => update(item.id, { description: e.target.value })}
              placeholder={t.offerings.descPh}
            />
          </div>
        );
      })}
      <div>
        <button type="button" className="btn btn-ghost" onClick={add}>
          {t.offerings.add}
        </button>
      </div>
      <textarea
        className="field"
        aria-label="Describe your products or services"
        value={answer?.text ?? ''}
        onChange={(e) => onChange({ text: e.target.value })}
        rows={3}
        placeholder={t.offerings.notesPh}
      />
    </div>
  );
}

function ContactEditor({
  contact,
  onChange,
  showErrors,
}: {
  contact: ContactDetailsAnswer;
  onChange: (partial: Partial<QuestionAnswer>) => void;
  showErrors: boolean;
}) {
  const { t } = useLocale();
  const set = (patch: Partial<ContactDetailsAnswer>) => onChange({ contact: { ...contact, ...patch } });
  const phone = contact.phone?.trim() ?? '';
  const email = contact.email?.trim() ?? '';
  const noneGiven = !phone && !email;
  const phoneBad = Boolean(phone) && !isValidPhone(phone);
  const emailBad = Boolean(email) && !isValidEmail(email);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <p className="field-hint" style={{ margin: 0 }}>
        <span style={{ color: 'var(--accent-clay)' }}>*</span> {t.contact.note}
      </p>
      <div className="field-grid">
        <div>
          <label className="field-label" htmlFor="contact-phone">
            {t.contact.phone}
            <span className="req">*</span>
          </label>
          <input
            id="contact-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            className="field"
            aria-invalid={phoneBad || (showErrors && noneGiven) || undefined}
            value={contact.phone ?? ''}
            onChange={(e) => set({ phone: e.target.value })}
            placeholder="+91 98450 12345"
          />
          {phoneBad && <p className="field-hint" style={{ color: 'var(--danger)' }}>{t.contact.phoneBad}</p>}
        </div>
        <div>
          <label className="field-label" htmlFor="contact-email">
            {t.contact.email}
            <span className="req">*</span>
          </label>
          <input
            id="contact-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            className="field"
            aria-invalid={emailBad || (showErrors && noneGiven) || undefined}
            value={contact.email ?? ''}
            onChange={(e) => set({ email: e.target.value })}
            placeholder="hello@yourbusiness.com"
          />
          {emailBad && <p className="field-hint" style={{ color: 'var(--danger)' }}>{t.contact.emailBad}</p>}
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="contact-location">
          {t.contact.address}
        </label>
        <input
          id="contact-location"
          className="field"
          autoComplete="street-address"
          value={contact.location ?? ''}
          onChange={(e) => set({ location: e.target.value })}
          placeholder={t.contact.addressPh}
        />
      </div>
      <div className="field-grid">
        <div>
          <label className="field-label" htmlFor="contact-hours">
            {t.contact.hours}
          </label>
          <input
            id="contact-hours"
            className="field"
            value={contact.hoursNote ?? ''}
            onChange={(e) => set({ hoursNote: e.target.value })}
            placeholder={t.contact.hoursPh}
          />
          <p className="field-hint">{t.contact.hoursHint}</p>
        </div>
        <div>
          <label className="field-label" htmlFor="contact-social">
            {t.contact.social}
          </label>
          <input
            id="contact-social"
            className="field"
            value={contact.websiteOrSocial ?? ''}
            onChange={(e) => set({ websiteOrSocial: e.target.value })}
            placeholder={t.contact.socialPh}
          />
        </div>
      </div>
    </div>
  );
}

export function QuestionInputs({
  question,
  answer,
  onChange,
  onPatchFile,
  onImport,
  showErrors,
  business,
  transcriptionService,
}: QuestionInputsProps) {
  const { t } = useLocale();
  const appendTranscript = (transcript: string) => {
    const existing = answer?.text?.trim() ?? '';
    onChange({ text: existing ? `${existing}\n${transcript}` : transcript, voiceTranscriptAccepted: true });
  };
  const toggle = (id: string) => {
    const prev = answer?.selectedOptions ?? [];
    onChange({ selectedOptions: prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id] });
  };
  const voice = question.voiceSupported ? (
    <VoiceRecorderPanel transcriptionService={transcriptionService} onAcceptTranscript={appendTranscript} />
  ) : null;

  switch (question.inputType) {
    case 'business_identity': {
      const identity = answer?.identity ?? {};
      const set = (patch: Partial<typeof identity>) => onChange({ identity: { ...identity, ...patch } });
      return (
        <div style={{ display: 'grid', gap: 18 }}>
          <WebsiteImport onApply={onImport} />
          <div>
            <label className="field-label" htmlFor="identity-name">
              {t.identity.name}
              <span className="req">*</span>
            </label>
            <input
              id="identity-name"
              className="field"
              autoComplete="organization"
              style={{ fontSize: 20, minHeight: 58 }}
              aria-invalid={(showErrors && !identity.businessName?.trim()) || undefined}
              value={identity.businessName ?? ''}
              onChange={(e) => set({ businessName: e.target.value })}
              placeholder={t.identity.namePh}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="identity-industry">
              {t.identity.industry}
              <span className="req">*</span>
            </label>
            <input
              id="identity-industry"
              className="field"
              list="industry-suggestions"
              aria-invalid={(showErrors && !identity.industry?.trim()) || undefined}
              value={identity.industry ?? ''}
              onChange={(e) => set({ industry: e.target.value })}
              placeholder={t.identity.industryPh}
            />
            <datalist id="industry-suggestions">
              {INDUSTRY_SUGGESTIONS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <p className="field-hint">{t.identity.industryHint}</p>
          </div>
        </div>
      );
    }

    case 'textarea_voice': {
      const length = answer?.text?.trim().length ?? 0;
      const min = question.minLength ?? 0;
      return (
        <div style={{ display: 'grid', gap: 12 }}>
          <textarea
            className="field"
            aria-label={question.title}
            aria-invalid={(showErrors && question.required && length < Math.max(1, min)) || undefined}
            value={answer?.text ?? ''}
            onChange={(e) => onChange({ text: e.target.value })}
            rows={6}
            placeholder={question.placeholder}
            style={{ fontSize: 17 }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            {question.examples?.length ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-muted)', maxWidth: '52ch', lineHeight: 1.5 }}>
                <span style={{ fontWeight: 600 }}>{t.text.examples}</span>
                <em>{question.examples.join(' · ')}</em>
              </p>
            ) : (
              <span />
            )}
            {question.required && min > 0 && (
              <span
                className="aakaar-mono"
                style={{ fontSize: 11.5, color: length >= min ? 'var(--success)' : 'var(--ink-muted)' }}
              >
                {length >= min ? t.text.enough : t.text.count(length, min)}
              </span>
            )}
          </div>
          {HINTED_QUESTIONS.has(question.id) && (
            <FollowUpHints
              questionId={question.id}
              questionTitle={question.title}
              answer={answer?.text ?? ''}
              businessName={business.name}
              industry={business.industry}
            />
          )}
          {voice}
        </div>
      );
    }

    case 'multi_select':
    case 'multi_select_text':
      return (
        <div style={{ display: 'grid', gap: 16 }}>
          <ChoiceGrid question={question} selected={answer?.selectedOptions ?? []} onToggle={toggle} />
          <textarea
            className="field"
            aria-label={`${question.title} additional details`}
            value={answer?.text ?? ''}
            onChange={(e) => onChange({ text: e.target.value })}
            rows={2}
            placeholder={question.placeholder}
          />
          {voice}
        </div>
      );

    case 'structured_offerings':
      return (
        <div style={{ display: 'grid', gap: 16 }}>
          <OfferingsEditor answer={answer} onChange={onChange} showErrors={showErrors} />
          {voice}
        </div>
      );

    case 'contact_group':
      return <ContactEditor contact={answer?.contact ?? {}} onChange={onChange} showErrors={showErrors} />;

    case 'file_upload_links':
      return (
        <MaterialUploadPanel
          files={answer?.files ?? []}
          links={answer?.links ?? []}
          onChangeFiles={(files) => onChange({ files })}
          onPatchFile={onPatchFile}
          onChangeLinks={(links) => onChange({ links })}
          showRequired={showErrors}
        />
      );

    case 'style_preferences':
      return (
        <div style={{ display: 'grid', gap: 18 }}>
          <ChoiceGrid question={question} selected={answer?.selectedOptions ?? []} onToggle={toggle} />
          <textarea
            className="field"
            aria-label="Visual preferences description"
            value={answer?.text ?? ''}
            onChange={(e) => onChange({ text: e.target.value })}
            rows={3}
            placeholder={question.placeholder}
          />
          <LinkAdder
            id="style-links"
            links={answer?.links ?? []}
            onChange={(links) => onChange({ links })}
            label={t.style.links}
            placeholder={t.style.linksPh}
          />
          {voice}
        </div>
      );

    default:
      return null;
  }
}
