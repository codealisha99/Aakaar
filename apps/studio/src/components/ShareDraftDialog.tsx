'use client';

import { useRef, useState } from 'react';
import { useLocale } from '../lib/i18n';
import { track } from '../lib/analytics';

/** "Continue on another device": creates a private link to this draft and lets the owner copy or share it. */
export function ShareDraftDialog({ createLink }: { createLink: () => Promise<string> }) {
  const { t } = useLocale();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'creating' | 'error' | 'copied'>('idle');

  const open = async () => {
    dialogRef.current?.showModal();
    setStatus('creating');
    try {
      setLink(await createLink());
      setStatus('idle');
      track('discovery_share_link', { result: 'created' });
    } catch {
      setStatus('error');
      track('discovery_share_link', { result: 'error' });
    }
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setStatus('copied');
    } catch {
      // Clipboard blocked: the link stays selectable in the field.
    }
  };

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <>
      <button type="button" className="btn btn-text btn-sm" onClick={() => void open()} aria-label={t.share.button} title={t.share.button}>
        <span aria-hidden="true">⇄</span> <span className="hide-sm">{t.share.button}</span>
      </button>
      <dialog ref={dialogRef} className="share-dialog" aria-labelledby="share-title">
        <h2 id="share-title" className="aakaar-display" style={{ fontSize: 30, margin: '0 0 10px' }}>
          {t.share.title}
        </h2>
        <p style={{ margin: '0 0 16px', color: 'var(--ink-secondary)', lineHeight: 1.6, fontSize: 14.5 }}>{t.share.body}</p>
        {status === 'creating' && <p role="status">{t.share.creating}</p>}
        {status === 'error' && (
          <p role="alert" style={{ color: 'var(--danger)' }}>
            {t.share.error}
          </p>
        )}
        {link && (
          <div style={{ display: 'grid', gap: 10 }}>
            <input className="field" readOnly value={link} aria-label={t.share.title} onFocus={(e) => e.currentTarget.select()} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" onClick={() => void copy()}>
                {status === 'copied' ? t.share.copied : t.share.copy}
              </button>
              {canShare && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => void navigator.share({ url: link, title: 'Aakaar' }).catch(() => undefined)}
                >
                  {t.share.share}
                </button>
              )}
            </div>
            <p className="field-hint" style={{ margin: 0 }}>
              {t.share.photosNote}
            </p>
          </div>
        )}
        <form method="dialog" style={{ marginTop: 18, textAlign: 'right' }}>
          <button className="btn btn-text">{t.share.close}</button>
        </form>
      </dialog>
    </>
  );
}
