const relativeFormatter = new Intl.RelativeTimeFormat('en', {
  numeric: 'auto',
});

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "3 hours ago", "yesterday". `now` is injectable for tests. */
export function formatRelativeTime(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const seconds = Math.round((then - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < MINUTE) return relativeFormatter.format(Math.round(seconds), 'second');
  if (abs < HOUR) return relativeFormatter.format(Math.round(seconds / MINUTE), 'minute');
  if (abs < DAY) return relativeFormatter.format(Math.round(seconds / HOUR), 'hour');
  return relativeFormatter.format(Math.round(seconds / DAY), 'day');
}

/** Single-line truncation with an ellipsis, used for revision requests in lists. */
export function truncateText(text: string, max = 120): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1).trimEnd()}…`;
}

export interface GuidedAnswer {
  question: string;
  answer: string;
}

/** Builds the revision instructions from guided answers: one `Q:`/`A:` pair per question. */
export function composeGuidedInstructions(answers: GuidedAnswer[]): string {
  return answers.map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n\n');
}
