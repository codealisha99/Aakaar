'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getSuggestions, requestRevision, type SiteQuestion } from '../../lib/site-api';
import { describeSiteError } from '../../lib/site-errors';
import { composeGuidedInstructions, type GuidedAnswer } from '../../lib/site-format';
import { QuestionCard, type AnswerState } from './QuestionCard';
import { button, cx, errorText, eyebrow, noticeText } from '../ui';

type Phase = 'idle' | 'loading' | 'ready' | 'error';

/** Joins the chosen option and optional free text into one answer. Null when nothing was given. */
function composeAnswer(state: AnswerState | undefined): string | null {
  const free = state?.text.trim() ?? '';
  const option = state?.option ?? null;
  if (option && free) return `${option} (${free})`;
  return option ?? (free || null);
}

interface Props {
  generationId: string;
  blocked: boolean;
}

export function GuidedQuestions({ generationId, blocked }: Props) {
  const router = useRouter();
  const abortRef = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [questions, setQuestions] = useState<SiteQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => () => abortRef.current?.abort(), []);

  const ask = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('loading');
    setError(null);
    setAnswers({});
    try {
      const payload = await getSuggestions(generationId, controller.signal);
      if (controller.signal.aborted) return;
      setQuestions(payload.questions);
      setPhase('ready');
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(describeSiteError(err, 'suggest'));
      setPhase('error');
    }
  };

  const pairs: GuidedAnswer[] = questions.flatMap((q) => {
    const answer = composeAnswer(answers[q.id]);
    return answer ? [{ question: q.question, answer }] : [];
  });

  const apply = async () => {
    if (pairs.length === 0 || blocked || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const accepted = await requestRevision(
        generationId,
        composeGuidedInstructions(pairs),
        'guided',
      );
      router.push(`/sites/${accepted.generationId}`);
    } catch (err) {
      setError(describeSiteError(err, 'revise'));
      setSubmitting(false);
    }
  };

  const setAnswer = (id: string, next: AnswerState) => {
    setAnswers((prev) => ({ ...prev, [id]: next }));
  };

  return (
    <section aria-labelledby="sw-guided-heading" className="grid gap-3.5">
      <div>
        <p id="sw-guided-heading" className={eyebrow}>
          Guided improvements
        </p>
        <p className={cx(noticeText, 'mb-3')}>
          Answer a few questions and Aakaar will turn your answers into changes.
        </p>
        {phase !== 'ready' && (
          <button
            type="button"
            onClick={ask}
            disabled={blocked || phase === 'loading'}
            className={cx(button('ghost'), 'w-full')}
          >
            {phase === 'error' ? 'Try again' : 'Ask me questions to improve it'}
          </button>
        )}
      </div>

      {phase === 'loading' && (
        <p role="status" aria-live="polite" className={cx(noticeText, 'flex items-center gap-2.5')}>
          <span aria-hidden="true" className="size-2 shrink-0 animate-breathe rounded-full bg-olive" />
          Reading your site and drafting a few questions. This can take up to 30 seconds.
        </p>
      )}

      {phase === 'error' && error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}

      {phase === 'ready' && questions.length === 0 && (
        <p role="status" className={noticeText}>
          Nothing stands out right now. Your site already covers the essentials.
        </p>
      )}

      {phase === 'ready' && questions.length > 0 && (
        <div className="grid gap-5.5">
          {questions.map((q) => (
            <QuestionCard
              key={q.id}
              question={q}
              answer={answers[q.id] ?? { option: null, text: '' }}
              disabled={blocked || submitting}
              onChange={(next) => setAnswer(q.id, next)}
            />
          ))}
          {error && (
            <p role="alert" className={errorText}>
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={apply}
            disabled={pairs.length === 0 || blocked || submitting}
            className={cx(button('olive'), 'w-full')}
          >
            {submitting ? 'Starting your change…' : 'Apply my answers'}
          </button>
        </div>
      )}
    </section>
  );
}
