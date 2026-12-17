'use client';

import { useRef, useState } from 'react';
import { useLocale } from '../lib/i18n';
import { track } from '../lib/analytics';
import { button, display, field } from './ui';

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
      <button type="button" className={button('text', 'sm')} onClick={() => void open()} aria-label={t.share.button} title={t.share.button}>
        <span aria-hidden="true">⇄</span> <span className="max-[720px]:hidden">{t.share.button}</span>
      </button>
      <dialog
        ref={dialogRef}
        className="m-auto w-[min(520px,calc(100vw-32px))] rounded-lg border border-line bg-paper p-7 text-ink shadow-lift"
        aria-labelledby="share-title"
      >
        <h2 id="share-title" className={`${display} mb-2.5 text-[30px]`}>
          {t.share.title}
        </h2>
        <p className="mb-4 text-[14.5px] leading-relaxed text-ink-2">{t.share.body}</p>
        {status === 'creating' && <p role="status">{t.share.creating}</p>}
        {status === 'error' && (
          <p role="alert" className="text-danger">
            {t.share.error}
          </p>
        )}
        {link && (
          <div className="grid gap-2.5">
            <input className={field} readOnly value={link} aria-label={t.share.title} onFocus={(e) => e.currentTarget.select()} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button('primary')} onClick={() => void copy()}>
                {status === 'copied' ? t.share.copied : t.share.copy}
              </button>
              {canShare && (
                <button
                  type="button"
                  className={button('ghost')}
                  onClick={() => void navigator.share({ url: link, title: 'Aakaar' }).catch(() => undefined)}
                >
                  {t.share.share}
                </button>
              )}
            </div>
            <p className="text-[12.5px] text-ink-muted">
              {t.share.photosNote}
            </p>
          </div>
        )}
        <form method="dialog" className="mt-[18px] text-right">
          <button className={button('text')}>{t.share.close}</button>
        </form>
      </dialog>
    </>
  );
}
