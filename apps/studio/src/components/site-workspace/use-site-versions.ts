'use client';

import { useCallback, useEffect, useState } from 'react';
import { getVersions, SiteApiError, type SiteVersionsPayload } from '../../lib/site-api';
import { describeSiteError } from '../../lib/site-errors';
import { isTerminalStatus } from '../../lib/site-progress';

export type VersionsState =
  | { phase: 'loading'; payload: null; message: null }
  | { phase: 'ready'; payload: SiteVersionsPayload; message: null }
  | { phase: 'unavailable'; payload: null; message: null }
  | { phase: 'error'; payload: null; message: string };

const INITIAL: VersionsState = {
  phase: 'loading',
  payload: null,
  message: null,
};

/**
 * Loads the project's version history. A 404 means the endpoint is not deployed yet, which is
 * reported as `unavailable` rather than an error. `refreshKey` triggers a reload when it changes.
 */
export function useSiteVersions(projectId: string | null, refreshKey: string) {
  const [state, setState] = useState<VersionsState>(INITIAL);

  const reload = useCallback(async () => {
    if (!projectId) return;
    try {
      const payload = await getVersions(projectId);
      setState({ phase: 'ready', payload, message: null });
    } catch (err) {
      if (err instanceof SiteApiError && err.kind === 'not_found') {
        setState({ phase: 'unavailable', payload: null, message: null });
      } else {
        setState({
          phase: 'error',
          payload: null,
          message: describeSiteError(err, 'versions'),
        });
      }
    }
  }, [projectId]);

  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  return { state, reload };
}

/** True when a revision of `generationId` is still building (blocks starting another one). */
export function hasRunningRevisionOf(
  payload: SiteVersionsPayload | null,
  generationId: string,
): boolean {
  return (
    payload?.versions.some(
      (v) => v.parentGenerationId === generationId && !isTerminalStatus(v.status),
    ) ?? false
  );
}
