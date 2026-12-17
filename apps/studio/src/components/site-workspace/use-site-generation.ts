'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  getGenerationStatus,
  getInspection,
  type GenerationInspectionPayload,
} from '../../lib/site-api';
import { describeSiteError } from '../../lib/site-errors';
import { isTerminalStatus } from '../../lib/site-progress';

const POLL_INTERVAL_MS = 4000;

export interface SiteGenerationState {
  inspection: GenerationInspectionPayload | null;
  /** Latest known status: from polling when live, otherwise from the inspection. */
  status: string;
  isTerminal: boolean;
  /** Set only when the first load failed (there is nothing to show yet). */
  loadError: string | null;
  /** Transient polling problem; polling keeps retrying. */
  pollError: string | null;
}

/** Loads the inspection once, then polls the lightweight status endpoint until the build ends. */
export function useSiteGeneration(generationId: string): SiteGenerationState {
  const [inspection, setInspection] = useState<GenerationInspectionPayload | null>(null);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  const reloadInspection = useCallback(async () => {
    try {
      const next = await getInspection(generationId);
      setInspection(next);
      setLoadError(null);
      setPollError(null);
    } catch (err) {
      const message = describeSiteError(err, 'load');
      setLoadError(message);
      setPollError(message);
    }
  }, [generationId]);

  useEffect(() => {
    void reloadInspection();
  }, [reloadInspection]);

  const status = liveStatus ?? inspection?.generation.status ?? 'pending';
  const terminal = isTerminalStatus(status);
  const loaded = inspection !== null;
  const inspectionStatus = inspection?.generation.status;

  useEffect(() => {
    if (!loaded || terminal) return;
    const timer = window.setInterval(async () => {
      try {
        const next = await getGenerationStatus(generationId);
        setLiveStatus(next.status);
        setPollError(null);
      } catch (err) {
        setPollError(describeSiteError(err, 'poll'));
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [generationId, loaded, terminal]);

  // Once the build ends, pull the full inspection again so the preview URL and report are fresh.
  useEffect(() => {
    if (!loaded || !terminal || inspectionStatus === status) return;
    void reloadInspection();
  }, [loaded, terminal, status, inspectionStatus, reloadInspection]);

  return {
    inspection,
    status,
    isTerminal: terminal,
    loadError: inspection ? null : loadError,
    pollError,
  };
}
