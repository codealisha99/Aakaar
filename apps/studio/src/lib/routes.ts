// Plain module (no 'use client'), so server components get the real strings.

/** Every "Start your website" goes here: the dashboard, which sends signed-out visitors to sign-up first. */
export const START_HREF = '/dashboard';

/** Sign-up (with a switch to sign-in) that returns to `next` afterwards. */
export const signInHref = (next?: string) =>
  `/signin?mode=signup${next ? `&next=${encodeURIComponent(next)}` : ''}`;

/** Only same-site paths, so a crafted link cannot send someone elsewhere after signing in. */
export const safeNext = (next: string | null | undefined): string =>
  next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : START_HREF;
