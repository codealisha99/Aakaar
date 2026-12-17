'use client';

import { useRef, type KeyboardEvent } from 'react';
import { ImprovePanel } from './ImprovePanel';
import { VersionsPanel } from './VersionsPanel';
import type { VersionsState } from './use-site-versions';
import { surface } from './styles';

export type SideTab = 'improve' | 'versions';

const TABS: ReadonlyArray<{ key: SideTab; label: string }> = [
  { key: 'improve', label: 'Improve' },
  { key: 'versions', label: 'Versions' },
];

interface Props {
  tab: SideTab;
  onTabChange: (tab: SideTab) => void;
  generationId: string;
  projectId: string | null;
  blockedReason: string | null;
  versions: VersionsState;
  onRetryVersions: () => void;
  onRestored: () => void;
}

export function SidePanel({
  tab,
  onTabChange,
  generationId,
  projectId,
  blockedReason,
  versions,
  onRetryVersions,
  onRestored,
}: Props) {
  const tabRefs = useRef<Record<SideTab, HTMLButtonElement | null>>({
    improve: null,
    versions: null,
  });

  const handleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.findIndex((t) => t.key === tab);
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    const target = TABS[next]?.key;
    if (!target) return;
    onTabChange(target);
    tabRefs.current[target]?.focus();
  };

  return (
    <div style={{ ...surface, overflow: 'hidden' }}>
      <div
        role="tablist"
        aria-label="Site tools"
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        {TABS.map((t) => {
          const selected = t.key === tab;
          return (
            <button
              key={t.key}
              ref={(el) => {
                tabRefs.current[t.key] = el;
              }}
              id={`sw-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`sw-panel-${t.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onTabChange(t.key)}
              onKeyDown={handleKey}
              className="aakaar-focus-ring"
              style={{
                minHeight: 52,
                border: 'none',
                borderBottom: selected ? '2px solid var(--accent-olive)' : '2px solid transparent',
                background: 'transparent',
                color: selected ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                fontFamily: 'inherit',
                fontSize: 14,
                fontWeight: selected ? 600 : 500,
                cursor: 'pointer',
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div
        id="sw-panel-improve"
        role="tabpanel"
        aria-labelledby="sw-tab-improve"
        hidden={tab !== 'improve'}
        style={{ padding: 20 }}
      >
        <ImprovePanel generationId={generationId} blockedReason={blockedReason} />
      </div>

      <div
        id="sw-panel-versions"
        role="tabpanel"
        aria-labelledby="sw-tab-versions"
        hidden={tab !== 'versions'}
        style={{ padding: 20 }}
      >
        <VersionsPanel
          generationId={generationId}
          projectId={projectId}
          versions={versions}
          onRetry={onRetryVersions}
          onRestored={onRestored}
        />
      </div>
    </div>
  );
}
