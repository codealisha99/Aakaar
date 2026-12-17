'use client';

import { useState } from 'react';
import { importWebsite, type ImportedDetails } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import { track } from '../lib/analytics';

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
      <button type="button" className="import-teaser" onClick={() => setOpen(true)}>
        <span aria-hidden="true">↯</span>
        <span>
          <strong>{t.identity.importTitle}</strong> {t.identity.importBody}
        </span>
      </button>
    );
  }

  return (
    <div className="card" style={{ padding: 18, display: 'grid', gap: 12 }}>
      <div>
        <strong style={{ fontSize: 14.5 }}>{t.identity.importTitle}</strong>
        <p className="field-hint" style={{ margin: '4px 0 0' }}>
          {t.identity.importBody}
        </p>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          type="url"
          inputMode="url"
          className="field"
          style={{ flex: '1 1 220px' }}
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
        <button type="button" className="btn btn-ghost" onClick={() => void run()} disabled={status === 'loading' || !url.trim()}>
          {status === 'loading' ? t.identity.importing : t.identity.importButton}
        </button>
      </div>

      {status === 'none' && <p className="field-hint" role="status">{t.identity.importNone}</p>}
      {status === 'error' && (
        <p className="field-hint" role="alert" style={{ color: 'var(--danger)' }}>
          {message}
        </p>
      )}
      {status === 'applied' && (
        <p className="field-hint" role="status" style={{ color: 'var(--success)' }}>
          ✓ {message}
        </p>
      )}

      {status === 'found' && found && (
        <div style={{ display: 'grid', gap: 8 }}>
          <p style={{ margin: 0, fontSize: 13.5 }}>{t.identity.importFound}</p>
          {present(found.details).map((key) => (
            <label key={key} className="import-row">
              <input
                type="checkbox"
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
                <span className="import-label">{t.identity.fields[key]}</span>
                <span className="import-value">
                  {key === 'socialLinks' ? found.details.socialLinks.join(', ') : found.details[key]}
                </span>
              </span>
            </label>
          ))}
          <div>
            <button type="button" className="btn btn-primary btn-sm" onClick={apply} disabled={selected.size === 0}>
              {t.identity.importUse}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
