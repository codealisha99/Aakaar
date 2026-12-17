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
import { badge, button, card, cx, field, fieldGrid, fieldHint, fieldLabel, fieldRequired, focusRing } from './ui';
import { type ConfirmedImport, WebsiteImport } from './WebsiteImport';

const textarea = cx(field, 'resize-y');
// Variants swap the recipe's size utilities rather than stacking conflicting ones.
const fieldLarge = field.replace('min-h-12', 'min-h-[58px]').replace('text-base', 'text-xl');
const textareaLarge = textarea.replace('text-base', 'text-[17px]');
const fieldError = 'mt-1.5 text-[12.5px] text-danger';

const CHOICE = cx(
  'relative flex min-h-[60px] flex-col gap-1 rounded-md border border-line bg-paper py-4 pr-11 pl-4 text-left',
  'transition-[border-color,background-color,transform] duration-200 ease-out hover:-translate-y-px hover:border-line-strong',
  'aria-pressed:border-olive aria-pressed:bg-olive-soft aria-pressed:shadow-[inset_0_0_0_1px_var(--color-olive)]',
  focusRing,
);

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
    <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5" role="group" aria-label={question.title}>
      {(question.options ?? []).map((opt) => {
        const isOn = selected.includes(opt.id);
        return (
          <button key={opt.id} type="button" data-choice className={cx(CHOICE, 'group/choice')} aria-pressed={isOn} onClick={() => onToggle(opt.id)}>
            <span className="text-[14.5px] font-semibold">{opt.label}</span>
            {opt.hint && <span className="text-[12.5px] text-ink-2">{opt.hint}</span>}
            <span
              className="absolute top-4 right-3.5 grid size-5 place-items-center rounded-sm border-[1.5px] border-line-strong text-xs text-white transition-colors duration-200 group-aria-pressed/choice:border-olive group-aria-pressed/choice:bg-olive"
              aria-hidden="true"
            >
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
    <div className="grid gap-3">
      {rows.map((item, idx) => {
        const nameMissing =
          showErrors && !item.name.trim() && (idx === 0 || Boolean(item.price?.trim() || item.description?.trim()));
        return (
          <div key={item.id} data-own-enter className={cx(card, 'grid gap-2.5 p-4')}>
            <div className="flex items-center justify-between">
              <span className={badge()}>{t.offerings.item(idx + 1)}</span>
              {rows.length > 1 && (
                <button type="button" className={button('text', 'sm')} onClick={() => remove(item.id)}>
                  {t.offerings.remove}
                </button>
              )}
            </div>
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2.5">
              <input
                className={field}
                aria-label={`Product or service ${idx + 1} name`}
                aria-invalid={nameMissing || undefined}
                value={item.name}
                onChange={(e) => update(item.id, { name: e.target.value })}
                onKeyDown={(e) => onNameKey(e, idx === rows.length - 1)}
                placeholder={t.offerings.namePh}
              />
              <input
                className={field}
                aria-label={`Product or service ${idx + 1} price`}
                value={item.price ?? ''}
                onChange={(e) => update(item.id, { price: e.target.value })}
                placeholder={t.offerings.pricePh}
              />
            </div>
            <input
              className={field}
              aria-label={`Product or service ${idx + 1} description`}
              value={item.description ?? ''}
              onChange={(e) => update(item.id, { description: e.target.value })}
              placeholder={t.offerings.descPh}
            />
          </div>
        );
      })}
      <div>
        <button type="button" className={button('ghost')} onClick={add}>
          {t.offerings.add}
        </button>
      </div>
      <textarea
        className={textarea}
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
    <div className="grid gap-4">
      <p className="text-[12.5px] text-ink-muted">
        <span className="text-clay">*</span> {t.contact.note}
      </p>
      <div className={fieldGrid}>
        <div>
          <label className={fieldLabel} htmlFor="contact-phone">
            {t.contact.phone}
            <span className={fieldRequired}>*</span>
          </label>
          <input
            id="contact-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            className={field}
            aria-invalid={phoneBad || (showErrors && noneGiven) || undefined}
            value={contact.phone ?? ''}
            onChange={(e) => set({ phone: e.target.value })}
            placeholder="+91 98450 12345"
          />
          {phoneBad && <p className={fieldError}>{t.contact.phoneBad}</p>}
        </div>
        <div>
          <label className={fieldLabel} htmlFor="contact-email">
            {t.contact.email}
            <span className={fieldRequired}>*</span>
          </label>
          <input
            id="contact-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            className={field}
            aria-invalid={emailBad || (showErrors && noneGiven) || undefined}
            value={contact.email ?? ''}
            onChange={(e) => set({ email: e.target.value })}
            placeholder="hello@yourbusiness.com"
          />
          {emailBad && <p className={fieldError}>{t.contact.emailBad}</p>}
        </div>
      </div>
      <div>
        <label className={fieldLabel} htmlFor="contact-location">
          {t.contact.address}
        </label>
        <input
          id="contact-location"
          className={field}
          autoComplete="street-address"
          value={contact.location ?? ''}
          onChange={(e) => set({ location: e.target.value })}
          placeholder={t.contact.addressPh}
        />
      </div>
      <div className={fieldGrid}>
        <div>
          <label className={fieldLabel} htmlFor="contact-hours">
            {t.contact.hours}
          </label>
          <input
            id="contact-hours"
            className={field}
            value={contact.hoursNote ?? ''}
            onChange={(e) => set({ hoursNote: e.target.value })}
            placeholder={t.contact.hoursPh}
          />
          <p className={fieldHint}>{t.contact.hoursHint}</p>
        </div>
        <div>
          <label className={fieldLabel} htmlFor="contact-social">
            {t.contact.social}
          </label>
          <input
            id="contact-social"
            className={field}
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
        <div className="grid gap-[18px]">
          <WebsiteImport onApply={onImport} />
          <div>
            <label className={fieldLabel} htmlFor="identity-name">
              {t.identity.name}
              <span className={fieldRequired}>*</span>
            </label>
            <input
              id="identity-name"
              className={fieldLarge}
              autoComplete="organization"
              aria-invalid={(showErrors && !identity.businessName?.trim()) || undefined}
              value={identity.businessName ?? ''}
              onChange={(e) => set({ businessName: e.target.value })}
              placeholder={t.identity.namePh}
            />
          </div>
          <div>
            <label className={fieldLabel} htmlFor="identity-industry">
              {t.identity.industry}
              <span className={fieldRequired}>*</span>
            </label>
            <input
              id="identity-industry"
              className={field}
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
            <p className={fieldHint}>{t.identity.industryHint}</p>
          </div>
        </div>
      );
    }

    case 'textarea_voice': {
      const length = answer?.text?.trim().length ?? 0;
      const min = question.minLength ?? 0;
      return (
        <div className="grid gap-3">
          <textarea
            className={textareaLarge}
            aria-label={question.title}
            aria-invalid={(showErrors && question.required && length < Math.max(1, min)) || undefined}
            value={answer?.text ?? ''}
            onChange={(e) => onChange({ text: e.target.value })}
            rows={6}
            placeholder={question.placeholder}
          />
          <div className="flex flex-wrap justify-between gap-3">
            {question.examples?.length ? (
              <p className="max-w-[52ch] text-[13px] leading-normal text-ink-muted">
                <span className="font-semibold">{t.text.examples}</span>
                <em>{question.examples.join(' · ')}</em>
              </p>
            ) : (
              <span />
            )}
            {question.required && min > 0 && (
              <span className={cx('font-mono text-[11.5px]', length >= min ? 'text-success' : 'text-ink-muted')}>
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
        <div className="grid gap-4">
          <ChoiceGrid question={question} selected={answer?.selectedOptions ?? []} onToggle={toggle} />
          <textarea
            className={textarea}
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
        <div className="grid gap-4">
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
        <div className="grid gap-[18px]">
          <ChoiceGrid question={question} selected={answer?.selectedOptions ?? []} onToggle={toggle} />
          <textarea
            className={textarea}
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
