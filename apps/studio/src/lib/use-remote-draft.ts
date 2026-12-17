'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteRemoteDraft, loadRemoteDraft, newDraftId, saveRemoteDraft } from './discovery-api';
import { type QuestionnaireState, toRemoteDraft } from './questionnaire/questionnaire-state';

const LOCAL_ID_KEY = 'aakaar-remote-draft-id';
const SYNC_DEBOUNCE_MS = 2000;

const readLocalId = (): string | null => {
  try {
    return window.localStorage.getItem(LOCAL_ID_KEY);
  } catch {
    return null;
  }
};
const writeLocalId = (id: string | null) => {
  try {
    if (id) window.localStorage.setItem(LOCAL_ID_KEY, id);
    else window.localStorage.removeItem(LOCAL_ID_KEY);
  } catch {
    // storage blocked: the link still works, syncing just stops on reload
  }
};

export const draftLink = (id: string): string => `${window.location.origin}/discover?draft=${encodeURIComponent(id)}`;

/** The `?draft=` id in the address bar, if the owner opened a continue-on-another-device link. */
export function draftIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('draft');
}

/**
 * Keeps a server copy of the draft once the owner asks for a continue-on-another-device link,
 * and keeps syncing it while they answer.
 */
export function useRemoteDraft(state: QuestionnaireState, enabled: boolean) {
  const [remoteId, setRemoteId] = useState<string | null>(null);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    setRemoteId(draftIdFromUrl() ?? readLocalId());
  }, []);

  useEffect(() => {
    if (!remoteId || !enabled) return;
    const timer = setTimeout(() => {
      void saveRemoteDraft(remoteId, toRemoteDraft(latest.current)).catch(() => undefined);
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [remoteId, enabled, state.answers, state.currentIndex, state.completed, state.skippedIds]);

  /** Creates (or reuses) the link and saves the current answers to it right away. */
  const createLink = useCallback(async (): Promise<string> => {
    const id = remoteId ?? newDraftId();
    await saveRemoteDraft(id, toRemoteDraft(latest.current));
    writeLocalId(id);
    setRemoteId(id);
    return draftLink(id);
  }, [remoteId]);

  const forget = useCallback(() => {
    if (remoteId) void deleteRemoteDraft(remoteId);
    writeLocalId(null);
    setRemoteId(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('draft')) {
      url.searchParams.delete('draft');
      window.history.replaceState(null, '', url.toString());
    }
  }, [remoteId]);

  /** Remember a link we were opened with so later edits keep syncing to it. */
  const adopt = useCallback((id: string) => {
    writeLocalId(id);
    setRemoteId(id);
  }, []);

  return { remoteId, createLink, forget, adopt, load: loadRemoteDraft };
}
