'use client';

import { useState } from 'react';
import { importWebsite, type ImportedDetails } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import { track } from '../lib/analytics';
import { button, card, cx, field, fieldHint, focusRing } from './ui';

type FieldKey = 'businessName' | 'description' | 'phone' | 'email' | 'address' | 'hours' | 'socialLinks';
const FIELD_ORDER: FieldKey[] = ['businessName', 'description', 'phone', 'email', 'address', 'hours', 'socialLinks'];

/** Selected, owner-confirmed details only. */
export type ConfirmedImport = Partial<Omit<ImportedDetails, 'imageUrls'>> & { sourceUrl: string };

export function WebsiteImport({ onApply }: { onApply: (details: ConfirmedImport) => number }) {
  const { t } = useLocale();
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'found' | 'none' | 'error' | 'applied'>('idle');
  const [message, setMessage] = useState('');
  const [found, setFound] = useState<{ sourceUrl: string; details: ImportedDetails } | null>(null);
  const [selected, setSelected] = useState<Set<FieldKey>>(new Set());
  const [open, setOpen] = useState(false);

  const present = (d: ImportedDetails) =>
    FIELD_ORDER.filter((k) => (k === 'socialLinks' ? d.socialLinks.length > 0 : Boolean(d[k])));

  const run = async () => {
    if (!url.trim()) return;
    setStatus('loading');
    try {
      const res = await importWebsite(url.trim());
      const keys = present(res.details);
      track('discovery_import', { result: keys.length ? 'found' : 'empty', fields: keys.length });
      if (keys.length === 0) {
        setStatus('none');
        return;
      }
      setFound(res);
      setSelected(new Set(keys));
      setStatus('found');
    } catch (err) {
      track('discovery_import', { result: 'error' });
      setMessage(err instanceof Error ? err.message : t.identity.importNone);
      setStatus('error');
    }
  };

  const apply = () => {
    if (!found) return;
    const picked: ConfirmedImport = { sourceUrl: found.sourceUrl };
    for (const key of selected) {
      if (key === 'socialLinks') picked.socialLinks = found.details.socialLinks;
      else picked[key] = found.details[key];
    }
    const count = onApply(picked);
    setMessage(t.identity.importApplied(count));
    setStatus('applied');
  };

  if (!open) {
    return (
      <button
        type="button"
        className={cx(
          'flex w-full items-start gap-3 rounded-md border border-dashed border-line-strong bg-olive-soft px-4 py-3.5 text-left text-sm leading-normal text-ink-2 hover:border-olive',
          focusRing,
        )}
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">↯</span>
        <span>
          <strong className="text-ink">{t.identity.importTitle}</strong> {t.identity.importBody}
        </span>
      </button>
    );
  }

  return (
    <div data-own-enter className={cx(card, 'grid gap-3 p-[18px]')}>
      <div>
        <strong className="text-[14.5px]">{t.identity.importTitle}</strong>
        <p className="mt-1 text-[12.5px] text-ink-muted">
          {t.identity.importBody}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          type="url"
          inputMode="url"
          className={cx(field, 'flex-[1_1_220px]')}
          aria-label={t.identity.importTitle}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void run();
            }
          }}
          placeholder={t.identity.importPh}
        />
        <button type="button" className={button('ghost')} onClick={() => void run()} disabled={status === 'loading' || !url.trim()}>
          {status === 'loading' ? t.identity.importing : t.identity.importButton}
        </button>
      </div>

      {status === 'none' && <p className={fieldHint} role="status">{t.identity.importNone}</p>}
      {status === 'error' && (
        <p className="mt-1.5 text-[12.5px] text-danger" role="alert">
          {message}
        </p>
      )}
      {status === 'applied' && (
        <p className="mt-1.5 text-[12.5px] text-success" role="status">
          ✓ {message}
        </p>
      )}

      {status === 'found' && found && (
        <div className="grid gap-2">
          <p className="text-[13.5px]">{t.identity.importFound}</p>
          {present(found.details).map((key) => (
            <label key={key} className="flex cursor-pointer items-start gap-2.5 rounded-sm border border-line bg-ivory px-3 py-2.5">
              <input
                type="checkbox"
                className="mt-[3px] accent-olive"
                checked={selected.has(key)}
                onChange={() =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  })
                }
              />
              <span>
                <span className="block text-[11.5px] text-ink-muted">{t.identity.fields[key]}</span>
                <span className="block text-sm wrap-anywhere">
                  {key === 'socialLinks' ? found.details.socialLinks.join(', ') : found.details[key]}
                </span>
              </span>
            </label>
          ))}
          <div>
            <button type="button" className={button('primary', 'sm')} onClick={apply} disabled={selected.size === 0}>
              {t.identity.importUse}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
