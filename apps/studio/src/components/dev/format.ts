/** Formatting helpers for the developer console. Pure, so they are unit-tested. */

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s % 60);
  return rest === 0 ? `${m} min` : `${m} min ${rest} s`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

export function formatRelative(iso: string | undefined, now: number = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '—';
  const diff = t - now;
  const abs = Math.abs(diff);
  if (abs < 60_000) return 'just now';
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of UNITS) {
    if (abs >= size) return rtf.format(Math.round(diff / size), unit);
  }
  return 'just now';
}

/** Middle-truncates long ids so the start and end stay recognisable. */
export function shortId(id: string, keep = 6): string {
  return id.length <= keep * 2 + 1 ? id : `${id.slice(0, keep)}…${id.slice(-keep)}`;
}

export type StatusTone = 'ok' | 'bad' | 'busy';

export function statusTone(status: string): StatusTone {
  if (status === 'completed' || status === 'success' || status === 'passed') return 'ok';
  if (status === 'failed' || status === 'error' || status === 'denied') return 'bad';
  return 'busy';
}

/** Turns snake/kebab status codes into readable labels: "qa_running" → "QA running". */
export function humanize(code: string): string {
  const text = code.replace(/[_-]+/g, ' ').trim().replace(/\bqa\b/gi, 'QA');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
