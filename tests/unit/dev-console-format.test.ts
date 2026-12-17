import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDuration,
  formatRelative,
  humanize,
  shortId,
  statusTone,
} from '../../apps/studio/src/components/dev/format';

describe('developer console formatting', () => {
  it('formats durations across units', () => {
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(-5)).toBe('—');
    expect(formatDuration(420)).toBe('420 ms');
    expect(formatDuration(4_250)).toBe('4.3 s');
    expect(formatDuration(42_000)).toBe('42 s');
    expect(formatDuration(120_000)).toBe('2 min');
    expect(formatDuration(125_000)).toBe('2 min 5 s');
  });

  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
    expect(formatBytes(NaN)).toBe('—');
  });

  it('formats relative times', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    expect(formatRelative('2026-12-18T11:59:30Z', now)).toBe('just now');
    expect(formatRelative('2026-12-18T11:55:00Z', now)).toBe('5 minutes ago');
    expect(formatRelative('2026-12-18T09:00:00Z', now)).toBe('3 hours ago');
    expect(formatRelative('2026-12-17T12:00:00Z', now)).toBe('yesterday');
    expect(formatRelative('not a date', now)).toBe('—');
  });

  it('shortens ids, maps status tones and humanizes codes', () => {
    expect(shortId('abc')).toBe('abc');
    expect(shortId('0123456789abcdefghij')).toBe('012345…efghij');
    expect(statusTone('completed')).toBe('ok');
    expect(statusTone('denied')).toBe('bad');
    expect(statusTone('qa_running')).toBe('busy');
    expect(humanize('qa_running')).toBe('QA running');
    expect(humanize('qa')).toBe('QA');
    expect(humanize('in-progress')).toBe('In progress');
  });
});
