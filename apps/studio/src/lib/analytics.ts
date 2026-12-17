import { track as vercelTrack } from '@vercel/analytics';

type Props = Record<string, string | number | boolean | null | undefined>;

/**
 * Funnel events for the discovery flow (Vercel Web Analytics custom events).
 * Never sends answer text or contact details — only step ids, counts and outcomes.
 */
export function track(event: string, props?: Props): void {
  try {
    vercelTrack(event, props);
  } catch {
    // analytics must never break the flow
  }
}
