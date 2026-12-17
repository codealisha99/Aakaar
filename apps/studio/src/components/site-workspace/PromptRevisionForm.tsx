'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { requestRevision } from '../../lib/site-api';
import { describeSiteError } from '../../lib/site-errors';
import { button, cx, errorText, eyebrow, fieldCompact, noticeText } from '../ui';
import { choiceChip } from './QuestionCard';

export const MAX_INSTRUCTIONS = 4000;

export const QUICK_SUGGESTIONS = [
  'Make it feel more premium',
  'Add a testimonials section',
  'Use warmer colours',
  'Make the headline punchier',
];

interface Props {
  generationId: string;
  blocked: boolean;
}

export function PromptRevisionForm({ generationId, blocked }: Props) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const instructions = text.trim();
  const disabled = blocked || submitting || instructions.length === 0;

  const insertSuggestion = (suggestion: string) => {
    setText((prev) => {
      const base = prev.trimEnd();
      return base ? `${base}\n${suggestion}` : suggestion;
    });
    textareaRef.current?.focus();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    setSubmitting(true);
    setError(null);
    try {
      const accepted = await requestRevision(generationId, instructions, 'prompt');
      router.push(`/sites/${accepted.generationId}`);
    } catch (err) {
      setError(describeSiteError(err, 'revise'));
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} aria-labelledby="sw-prompt-heading" className="grid gap-3">
      <div>
        <p id="sw-prompt-heading" className={eyebrow}>
          Describe a change
        </p>
        <label htmlFor="sw-revision-prompt" className="mb-2 block text-[13px] font-semibold leading-normal text-ink">
          Describe what you&apos;d like to change
        </label>
        <textarea
          id="sw-revision-prompt"
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_INSTRUCTIONS}
          rows={4}
          disabled={blocked || submitting}
          aria-describedby={blocked ? 'sw-edit-blocked' : 'sw-prompt-help'}
          placeholder="For example: keep the layout, but make the hero feel calmer and more confident."
          className={cx(fieldCompact, 'min-h-26 resize-y')}
        />
        <p id="sw-prompt-help" className={cx(noticeText, 'mt-1.5 text-[12.5px]')}>
          Aakaar keeps what already works and changes only what you ask for.
        </p>
      </div>

      <div role="group" aria-label="Quick suggestions" className="flex flex-wrap gap-2">
        {QUICK_SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className={choiceChip}
            disabled={blocked || submitting}
            onClick={() => insertSuggestion(suggestion)}
          >
            {suggestion}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={disabled}
        className={cx(button('olive'), 'w-full')}
      >
        {submitting ? 'Starting your change…' : 'Build this change'}
      </button>
    </form>
  );
}
