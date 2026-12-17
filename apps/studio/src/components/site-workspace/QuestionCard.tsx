'use client';

import type { SiteQuestion } from '../../lib/site-api';
import { inputStyle, noticeText } from './styles';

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
    <fieldset disabled={disabled} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <legend
        id={legendId}
        style={{
          padding: 0,
          marginBottom: 4,
          fontSize: 14.5,
          fontWeight: 600,
          lineHeight: 1.45,
        }}
      >
        {question.question}
      </legend>
      <p style={{ ...noticeText, fontSize: 12.5, marginBottom: 10 }}>{question.why}</p>
      <div
        role="radiogroup"
        aria-labelledby={legendId}
        style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}
      >
        {question.options.map((option) => (
          <label key={option} className="sw-chip">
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
        <div style={{ marginTop: 12 }}>
          <label htmlFor={textId} style={{ ...noticeText, display: 'block', marginBottom: 6 }}>
            Add detail (optional)
          </label>
          <input
            id={textId}
            type="text"
            maxLength={FREE_TEXT_MAX}
            value={answer.text}
            onChange={(e) => onChange({ ...answer, text: e.target.value })}
            style={inputStyle}
          />
        </div>
      )}
    </fieldset>
  );
}
