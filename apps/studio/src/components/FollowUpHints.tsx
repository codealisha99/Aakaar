'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchFollowUps } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import { track } from '../lib/analytics';
import { button } from './ui';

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
    <div className="rounded-md border-l-3 border-olive bg-olive-soft px-4 py-3 text-sm" role="note" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold">{t.hints.title}</span>
        <button type="button" className={button('text', 'sm')} onClick={() => setHidden(true)}>
          {t.hints.dismiss}
        </button>
      </div>
      <ul className="mt-1.5 list-disc pl-[18px] leading-relaxed text-ink-2">
        {hints.map((hint) => (
          <li key={hint}>{hint}</li>
        ))}
      </ul>
    </div>
  );
}
