'use client';

import { useState, type ChangeEvent } from 'react';
import { normaliseHexInput } from '../../lib/site-edit/colours';
import { summarizeChanges } from '../../lib/site-edit/summary';
import type { EditSession } from './use-edit-session';
import { button, cx, errorText, fieldCompact, focusRing, noticeText } from '../ui';

const labelClass = 'm-0 p-0 text-[13px] font-semibold text-ink';

const MAX_TEXT_BUTTONS = 40;

interface Props {
  session: EditSession;
}

export function EditPanel({ session }: Props) {
  const changeLabel = summarizeChanges({
    texts: session.textChanges,
    colours: session.colours.filter((c) => c.value !== c.original).length,
  });

  return (
    <div className="grid gap-5">
      <div>
        <p className={cx(labelClass, 'mb-1.5')}>Edit this version</p>
        <p className={noticeText}>
          Click any text in the preview to change it. Press Enter to keep the change, or Esc to cancel.
          Saving creates a new version; this one stays as it is.
        </p>
      </div>

      {session.loadError && (
        <p role="alert" className={errorText}>
          {session.loadError}
        </p>
      )}

      {session.ready && session.pages.length > 1 && (
        <div className="grid gap-1.5">
          <label htmlFor="sw-edit-page" className={labelClass}>
            Page
          </label>
          <select
            id="sw-edit-page"
            value={session.selectedPage}
            onChange={(e) => session.selectPage(e.target.value)}
            className={cx(fieldCompact, 'min-h-10')}
          >
            {session.pages.map((p) => (
              <option key={p} value={p}>
                {p.replace(/^workspace\//, '')}
              </option>
            ))}
          </select>
        </div>
      )}

      {session.ready && <TextList session={session} />}
      {session.ready && <ColourFields session={session} />}

      <div className="grid gap-2.5">
        <p role="status" aria-live="polite" className={noticeText}>
          {changeLabel || 'No changes yet.'}
        </p>
        {session.saveError && (
          <p role="alert" className={errorText}>
            {session.saveError}
          </p>
        )}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void session.save()}
            disabled={!session.dirty || session.saving}
            className={button('olive')}
          >
            {session.saving ? 'Saving…' : 'Save as new version'}
          </button>
          <button
            type="button"
            onClick={session.discard}
            disabled={!session.dirty || session.saving}
            className={button('ghost')}
          >
            Discard changes
          </button>
        </div>
      </div>
    </div>
  );
}

function TextList({ session }: Props) {
  const targets = session.textTargets.slice(0, MAX_TEXT_BUTTONS);
  return (
    <section aria-labelledby="sw-edit-texts" className="grid gap-2">
      <h3 id="sw-edit-texts" className={labelClass}>
        Text on this page
      </h3>
      {targets.length === 0 ? (
        <p className={noticeText}>Loading the page text…</p>
      ) : (
        <ul className="m-0 grid max-h-60 list-none gap-1.5 overflow-y-auto p-0">
          {targets.map((t) => (
            <li key={t.index}>
              <button
                type="button"
                onClick={() => session.canvasRef.current?.startEdit(t.index)}
                aria-label={`Edit ${t.tag} text: ${t.text}`}
                className={cx(
                  'block min-h-9 w-full truncate rounded-sm border border-line bg-ivory px-2.5 py-1.5 text-left text-[13px] text-ink',
                  'transition-colors duration-200 hover:border-line-strong',
                  focusRing,
                )}
              >
                <span className="text-[11px] uppercase text-ink-muted">{t.tag}</span> {t.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ColourFields({ session }: Props) {
  return (
    <fieldset className="m-0 grid gap-2.5 border-0 p-0">
      <legend className={cx(labelClass, 'mb-2')}>Brand colours</legend>
      {session.colours.length === 0 ? (
        <p className={noticeText}>No colour settings were found in this site&apos;s stylesheets.</p>
      ) : (
        session.colours.map((c) => (
          <ColourRow
            key={`${session.nonce}:${c.name}`}
            label={c.label}
            value={c.value}
            onChange={(hex) => session.setColour(c.name, hex)}
          />
        ))
      )}
    </fieldset>
  );
}

function ColourRow({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [draft, setDraft] = useState(value);
  const valid = normaliseHexInput(draft) !== null;
  const handleText = (e: ChangeEvent<HTMLInputElement>) => {
    setDraft(e.target.value);
    const hex = normaliseHexInput(e.target.value);
    if (hex) onChange(hex);
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
      <span className="text-[13.5px] text-ink">{label}</span>
      <input
        type="color"
        aria-label={`${label} colour`}
        value={normaliseHexInput(value) ?? '#000000'}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(e.target.value);
        }}
        className={cx('h-9 w-11 cursor-pointer rounded-sm border border-line-strong bg-transparent p-0.5', focusRing)}
      />
      <input
        type="text"
        aria-label={`${label} hex value`}
        aria-invalid={!valid}
        value={draft}
        onChange={handleText}
        spellCheck={false}
        maxLength={7}
        className={cx(
          'w-24 rounded-sm border border-line-strong bg-ivory px-2.5 py-2 font-mono text-sm',
          'focus:border-olive focus:shadow-ring-olive focus:outline-none aria-invalid:border-danger',
        )}
      />
    </div>
  );
}
