'use client';

import { EditCanvas } from './EditCanvas';
import type { EditSession } from './use-edit-session';
import { noticeText, errorText, surface } from './styles';

interface Props {
  session: EditSession;
}

/** The preview area while the Edit tab is open: click any text to change it. */
export function EditStage({ session }: Props) {
  if (session.loadError) {
    return (
      <section aria-label="Visual editor" style={{ ...surface, padding: 20 }}>
        <p role="alert" style={errorText}>
          {session.loadError}
        </p>
      </section>
    );
  }
  if (!session.ready) {
    return (
      <section aria-label="Visual editor" style={{ ...surface, padding: 20 }}>
        <p role="status" style={noticeText}>
          Opening the editor…
        </p>
      </section>
    );
  }
  return (
    <section aria-label="Visual editor" style={{ ...surface, padding: 16 }}>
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
