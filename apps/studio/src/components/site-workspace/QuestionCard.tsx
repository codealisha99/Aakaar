'use client';

import type { SiteQuestion } from '../../lib/site-api';
import { cx, fieldCompact, focusRing, noticeText } from '../ui';

/** Pill toggle. As a <label> it wraps a visually hidden radio/checkbox and lights up when checked. */
export const choiceChip = cx(
  'relative inline-flex min-h-9 cursor-pointer items-center rounded-full border border-line-strong bg-paper px-3.5 py-1.5',
  'text-[13px] leading-[1.3] text-ink-2 transition-colors duration-200 hover:not-disabled:border-ink/40',
  'has-checked:border-olive has-checked:bg-olive has-checked:text-white',
  'disabled:cursor-not-allowed disabled:opacity-55',
  '[&_input]:pointer-events-none [&_input]:absolute [&_input]:m-0 [&_input]:size-px [&_input]:opacity-0',
  'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-olive',
  focusRing,
);

export interface AnswerState {
  option: string | null;
  text: string;
}

export const FREE_TEXT_MAX = 300;

interface Props {
  question: SiteQuestion;
  answer: AnswerState;
  disabled: boolean;
  onChange: (next: AnswerState) => void;
}

export function QuestionCard({ question, answer, disabled, onChange }: Props) {
  const legendId = `sw-q-${question.id}-legend`;
  const textId = `sw-q-${question.id}-text`;

  return (
    <fieldset disabled={disabled} className="m-0 min-w-0 border-0 p-0">
      <legend id={legendId} className="mb-1 p-0 text-[14.5px] font-semibold leading-[1.45]">
        {question.question}
      </legend>
      <p className={cx(noticeText, 'mb-2.5 text-[12.5px]')}>{question.why}</p>
      <div role="radiogroup" aria-labelledby={legendId} className="flex flex-wrap gap-2">
        {question.options.map((option) => (
          <label key={option} className={choiceChip}>
            <input
              type="radio"
              name={`sw-q-${question.id}`}
              value={option}
              checked={answer.option === option}
              onChange={() => onChange({ ...answer, option })}
            />
            {option}
          </label>
        ))}
      </div>
      {question.allowFreeText && (
        <div className="mt-3">
          <label htmlFor={textId} className={cx(noticeText, 'mb-1.5 block')}>
            Add detail (optional)
          </label>
          <input
            id={textId}
            type="text"
            maxLength={FREE_TEXT_MAX}
            value={answer.text}
            onChange={(e) => onChange({ ...answer, text: e.target.value })}
            className={fieldCompact}
          />
        </div>
      )}
    </fieldset>
  );
}
