'use client';

import { EditCanvas } from './EditCanvas';
import type { EditSession } from './use-edit-session';
import { card, cx, errorText, noticeText } from '../ui';

interface Props {
  session: EditSession;
}

/** The preview area while the Edit tab is open: click any text to change it. */
export function EditStage({ session }: Props) {
  if (session.loadError) {
    return (
      <section aria-label="Visual editor" className={cx(card, 'p-5')}>
        <p role="alert" className={errorText}>
          {session.loadError}
        </p>
      </section>
    );
  }
  if (!session.ready) {
    return (
      <section aria-label="Visual editor" className={cx(card, 'p-5')}>
        <p role="status" className={noticeText}>
          Opening the editor…
        </p>
      </section>
    );
  }
  return (
    <section aria-label="Visual editor" className={cx(card, 'p-4')}>
      <EditCanvas
        key={`${session.nonce}:${session.selectedPage}`}
        title={`Editable preview of ${session.selectedPage.replace(/^workspace\//, '')}`}
        srcDoc={session.srcDoc}
        baseHref={session.baseHref}
        colourEdits={Object.fromEntries(
          session.colours.filter((c) => c.value !== c.original).map((c) => [c.name, c.value]),
        )}
        canvasRef={session.canvasRef}
        onTextChanges={session.onTextChanges}
        onTextTargets={session.onTextTargets}
      />
    </section>
  );
}
