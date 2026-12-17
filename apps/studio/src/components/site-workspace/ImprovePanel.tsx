'use client';

import { PromptRevisionForm } from './PromptRevisionForm';
import { GuidedQuestions } from './GuidedQuestions';
import { cx, noticeText } from '../ui';

interface Props {
  generationId: string;
  blockedReason: string | null;
}

export function ImprovePanel({ generationId, blockedReason }: Props) {
  const blocked = blockedReason !== null;
  return (
    <div className="grid gap-6">
      {blockedReason && (
        <p id="sw-edit-blocked" role="status" className={cx(noticeText, 'rounded-sm bg-surface px-3 py-2.5')}>
          {blockedReason}
        </p>
      )}
      <PromptRevisionForm generationId={generationId} blocked={blocked} />
      <hr className="m-0 border-0 border-t border-line" />
      <GuidedQuestions generationId={generationId} blocked={blocked} />
    </div>
  );
}
