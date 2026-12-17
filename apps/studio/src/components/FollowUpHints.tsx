'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchFollowUps } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import { track } from '../lib/analytics';

const MIN_CHARS = 40;
const DEBOUNCE_MS = 1800;

/**
 * After the owner pauses typing, asks the API for up to two follow-up questions that would make
 * the answer more specific. Suggestions only: the owner writes any additions themselves.
 */
export function FollowUpHints({
  questionId,
  questionTitle,
  answer,
  businessName,
  industry,
}: {
  questionId: string;
  questionTitle: string;
  answer: string;
  businessName?: string;
  industry?: string;
}) {
  const { t } = useLocale();
  const [hints, setHints] = useState<string[]>([]);
  const [hidden, setHidden] = useState(false);
  const lastAsked = useRef('');

  useEffect(() => {
    const text = answer.trim();
    if (hidden || text.length < MIN_CHARS) return;
    // Only ask again after a meaningful change.
    if (Math.abs(text.length - lastAsked.current.length) < 25 && lastAsked.current) return;
    const timer = setTimeout(async () => {
      lastAsked.current = text;
      const result = await fetchFollowUps({ questionTitle, answer: text, businessName, industry });
      setHints(result);
      if (result.length) track('discovery_hints_shown', { question: questionId, count: result.length });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [answer, hidden, questionTitle, questionId, businessName, industry]);

  if (hidden || hints.length === 0) return null;
  return (
    <div className="hints" role="note" aria-live="polite">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline' }}>
        <span className="hints-title">{t.hints.title}</span>
        <button type="button" className="btn btn-text btn-sm" onClick={() => setHidden(true)}>
          {t.hints.dismiss}
        </button>
      </div>
      <ul>
        {hints.map((hint) => (
          <li key={hint}>{hint}</li>
        ))}
      </ul>
    </div>
  );
}
