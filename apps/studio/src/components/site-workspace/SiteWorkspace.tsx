'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { archiveUrlFor, previewUrlFor } from '../../lib/site-api';
import { SiteTopBar } from './SiteTopBar';
import { PreviewStage } from './PreviewStage';
import { BuildProgress } from './BuildProgress';
import { FailedNotice } from './FailedNotice';
import { SidePanel, type SideTab } from './SidePanel';
import { EditPanel } from './EditPanel';
import { EditStage } from './EditStage';
import { useEditSession } from './use-edit-session';
import { useSiteGeneration } from './use-site-generation';
import { hasRunningRevisionOf, useSiteVersions } from './use-site-versions';
import { noticeText } from './styles';

interface Props {
  generationId: string;
}

/** Why the Improve tab cannot start a change to this version right now. Null when it can. */
function editBlockReason(status: string, revisionRunning: boolean): string | null {
  if (status === 'failed') {
    return "This version didn't finish, so changes can't be built on top of it. Restore a ready version from Versions first.";
  }
  if (status !== 'completed') return 'You can describe changes once this version is ready.';
  if (revisionRunning) return 'A change to this version is already being built.';
  return null;
}

export function SiteWorkspace({ generationId }: Props) {
  const site = useSiteGeneration(generationId);
  const { inspection, status, isTerminal } = site;
  const projectId = inspection?.generation.projectId ?? null;
  const { state: versions, reload: reloadVersions } = useSiteVersions(
    projectId,
    isTerminal ? status : 'live',
  );
  const [requestedTab, setTab] = useState<SideTab>('improve');
  const editable = status === 'completed';
  const tab: SideTab = requestedTab === 'edit' && !editable ? 'improve' : requestedTab;
  const session = useEditSession(
    generationId,
    inspection?.artifacts.map((a) => a.path) ?? [],
    tab === 'edit' && editable,
  );

  // Leaving the editor drops unsaved edits, so ask first.
  const changeTab = (next: SideTab) => {
    if (tab === 'edit' && next !== 'edit' && !session.requestLeave()) return;
    setTab(next);
  };

  const openImprove = useCallback(() => {
    setTab('improve');
    window.requestAnimationFrame(() => document.getElementById('sw-revision-prompt')?.focus());
  }, []);

  if (!inspection) {
    return (
      <Shell>
        {site.loadError ? (
          <div role="alert" style={{ display: 'grid', gap: 12, justifyItems: 'start' }}>
            <p style={{ ...noticeText, color: 'var(--danger)' }}>{site.loadError}</p>
            <a
              href="/studio"
              className="aakaar-focus-ring"
              style={{ color: 'var(--accent-olive)', fontSize: 14 }}
            >
              Back to your sites
            </a>
          </div>
        ) : (
          <p role="status" style={noticeText}>
            Loading your site…
          </p>
        )}
      </Shell>
    );
  }

  const payload = versions.phase === 'ready' ? versions.payload : null;
  const mine = payload?.versions.find((v) => v.generationId === generationId);
  const siteName = inspection.project?.name ?? payload?.projectName ?? 'Your website';
  const versionLabel = mine
    ? `Version ${mine.version}${mine.isCurrent ? ' · current' : ''}`
    : 'This version';
  const previewReady = inspection.previewStatus.available;
  const previewUrl = inspection.previewStatus.url ?? previewUrlFor(generationId);
  const revisionRunning = hasRunningRevisionOf(payload, generationId);

  let stage: ReactNode;
  if (status === 'completed' && tab === 'edit') {
    stage = <EditStage session={session} />;
  } else if (status === 'completed') {
    stage = <PreviewStage previewUrl={previewUrl} siteName={siteName} />;
  } else if (status === 'failed') {
    stage = (
      <>
        <FailedNotice onTryAgain={openImprove} hasPreview={previewReady} />
        {previewReady && (
          <PreviewStage
            previewUrl={previewUrl}
            siteName={siteName}
            note="This is the last draft that was produced for this version."
          />
        )}
      </>
    );
  } else {
    stage = <BuildProgress status={status} pollError={site.pollError} />;
  }

  return (
    <div
      className="aakaar-grid-bg"
      style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}
    >
      <SiteTopBar
        generationId={generationId}
        siteName={siteName}
        versionLabel={versionLabel}
        status={status}
        openUrl={status === 'completed' || previewReady ? previewUrl : null}
        archiveUrl={status === 'completed' ? archiveUrlFor(generationId) : null}
      />
      <div className="sw-layout">
        <div className="sw-main">{stage}</div>
        <aside className="sw-aside">
          <SidePanel
            tab={tab}
            onTabChange={changeTab}
            generationId={generationId}
            projectId={projectId}
            blockedReason={editBlockReason(status, revisionRunning)}
            versions={versions}
            onRetryVersions={reloadVersions}
            onRestored={reloadVersions}
            editPanel={editable ? <EditPanel session={session} /> : null}
          />
        </aside>
      </div>
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="aakaar-grid-bg" style={{ minHeight: '100vh', padding: '48px 24px' }}>
      <div style={{ maxWidth: 560, margin: '0 auto' }}>{children}</div>
    </main>
  );
}
