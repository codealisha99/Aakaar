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
import { cx, errorText, focusRing, noticeText } from '../ui';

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
          <div role="alert" className="grid justify-items-start gap-3">
            <p className={errorText}>{site.loadError}</p>
            <a href="/dashboard" className={cx('text-sm text-olive', focusRing)}>
              Go to your websites
            </a>
          </div>
        ) : (
          <p role="status" className={noticeText}>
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
    <div className="flex min-h-screen flex-col">
      <SiteTopBar
        generationId={generationId}
        siteName={siteName}
        versionLabel={versionLabel}
        status={status}
        openUrl={status === 'completed' || previewReady ? previewUrl : null}
        archiveUrl={status === 'completed' ? archiveUrlFor(generationId) : null}
      />
      <div className="mx-auto grid w-full max-w-[1240px] grid-cols-1 items-start gap-6 px-4 pt-5 pb-12 sm:px-6 sm:pt-7 sm:pb-16 min-[960px]:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">{stage}</div>
        <aside className="min-w-0 min-[960px]:sticky min-[960px]:top-24">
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
    <main className="min-h-screen px-6 py-12">
      <div className="mx-auto max-w-[560px]">{children}</div>
    </main>
  );
}
