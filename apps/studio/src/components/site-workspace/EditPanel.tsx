'use client';

import { useState, type ChangeEvent } from 'react';
import { normaliseHexInput } from '../../lib/site-edit/colours';
import { summarizeChanges } from '../../lib/site-edit/summary';
import type { EditSession } from './use-edit-session';
import { errorText, inputStyle, noticeText, primaryButton, disabledButton, secondaryButton } from './styles';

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
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <p style={{ ...noticeText, marginBottom: 6, color: 'var(--ink-primary)', fontWeight: 600 }}>Edit this version</p>
        <p style={noticeText}>
          Click any text in the preview to change it. Press Enter to keep the change, or Esc to cancel.
          Saving creates a new version; this one stays as it is.
        </p>
      </div>

      {session.loadError && (
        <p role="alert" style={errorText}>
          {session.loadError}
        </p>
      )}

      {session.ready && session.pages.length > 1 && (
        <div style={{ display: 'grid', gap: 6 }}>
          <label htmlFor="sw-edit-page" style={labelStyle}>
            Page
          </label>
          <select
            id="sw-edit-page"
            value={session.selectedPage}
            onChange={(e) => session.selectPage(e.target.value)}
            style={{ ...inputStyle, minHeight: 40 }}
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

      <div style={{ display: 'grid', gap: 10 }}>
        <p role="status" aria-live="polite" style={noticeText}>
          {changeLabel || 'No changes yet.'}
        </p>
        {session.saveError && (
          <p role="alert" style={errorText}>
            {session.saveError}
          </p>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void session.save()}
            disabled={!session.dirty || session.saving}
            className="aakaar-focus-ring"
            style={session.dirty && !session.saving ? primaryButton : disabledButton}
          >
            {session.saving ? 'Saving…' : 'Save as new version'}
          </button>
          <button
            type="button"
            onClick={session.discard}
            disabled={!session.dirty || session.saving}
            className="aakaar-focus-ring"
            style={{ ...(session.dirty ? secondaryButton : disabledButton) }}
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
    <section aria-labelledby="sw-edit-texts" style={{ display: 'grid', gap: 8 }}>
      <h3 id="sw-edit-texts" style={{ ...labelStyle, margin: 0 }}>
        Text on this page
      </h3>
      {targets.length === 0 ? (
        <p style={noticeText}>Loading the page text…</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
          {targets.map((t) => (
            <li key={t.index}>
              <button
                type="button"
                onClick={() => session.canvasRef.current?.startEdit(t.index)}
                className="aakaar-focus-ring"
                aria-label={`Edit ${t.tag} text: ${t.text}`}
                style={textButton}
              >
                <span style={{ color: 'var(--ink-muted)', fontSize: 11, textTransform: 'uppercase' }}>{t.tag}</span>{' '}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.text}</span>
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
    <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 10 }}>
      <legend style={{ ...labelStyle, padding: 0, marginBottom: 8 }}>Brand colours</legend>
      {session.colours.length === 0 ? (
        <p style={noticeText}>No colour settings were found in this site&apos;s stylesheets.</p>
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
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto', gap: 8, alignItems: 'center' }}>
      <span style={{ fontSize: 13.5, color: 'var(--ink-primary)' }}>{label}</span>
      <input
        type="color"
        aria-label={`${label} colour`}
        value={normaliseHexInput(value) ?? '#000000'}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(e.target.value);
        }}
        style={{ width: 44, height: 36, padding: 2, border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-sm)', background: 'transparent', cursor: 'pointer' }}
      />
      <input
        type="text"
        aria-label={`${label} hex value`}
        aria-invalid={!valid}
        value={draft}
        onChange={handleText}
        spellCheck={false}
        maxLength={7}
        style={{ ...inputStyle, width: 96, padding: '8px 10px', fontFamily: 'var(--font-mono)', borderColor: valid ? undefined : 'var(--danger)' }}
      />
    </div>
  );
}

const labelStyle = {
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--ink-primary)',
} as const;

const textButton = {
  width: '100%',
  minHeight: 36,
  padding: '6px 10px',
  textAlign: 'left',
  border: '1px solid var(--border-hairline)',
  borderRadius: 'var(--radius-sm)',
  background: 'var(--bg-ivory)',
  color: 'var(--ink-primary)',
  fontFamily: 'inherit',
  fontSize: 13,
  cursor: 'pointer',
  display: 'block',
  overflow: 'hidden',
} as const;
