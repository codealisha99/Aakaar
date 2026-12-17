'use client';

import { PromptRevisionForm } from './PromptRevisionForm';
import { GuidedQuestions } from './GuidedQuestions';
import { noticeText } from './styles';

interface Props {
  generationId: string;
  blockedReason: string | null;
}

export function ImprovePanel({ generationId, blockedReason }: Props) {
  const blocked = blockedReason !== null;
  return (
    <div style={{ display: 'grid', gap: 24 }}>
      {blockedReason && (
        <p
          id="sw-edit-blocked"
          role="status"
          style={{
            ...noticeText,
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          {blockedReason}
        </p>
      )}
      <PromptRevisionForm generationId={generationId} blocked={blocked} />
      <hr
        style={{
          border: 0,
          borderTop: '1px solid var(--border-hairline)',
          margin: 0,
        }}
      />
      <GuidedQuestions generationId={generationId} blocked={blocked} />
    </div>
  );
}
