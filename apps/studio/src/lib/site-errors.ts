import { SiteApiError } from './site-api';

export type SiteErrorContext = 'load' | 'revise' | 'suggest' | 'versions' | 'restore' | 'poll';

const GENERIC = 'Something went wrong. Please try again.';

/** Turns an API failure into customer-facing copy for the given action. */
export function describeSiteError(err: unknown, context: SiteErrorContext): string {
  if (!(err instanceof SiteApiError)) return GENERIC;

  switch (err.kind) {
    case 'network':
      return 'We could not reach Aakaar. Check your connection and try again.';
    case 'unavailable':
      return 'The build service is busy right now. Please try again in a moment.';
    case 'rate_limited':
      return 'You have reached the limit on new changes for this hour. Please try again a little later.';
    case 'conflict':
      if (context === 'restore') return "This version isn't ready to restore yet.";
      return "This version is still being built, so it can't be changed yet. Wait until it's ready and try again.";
    case 'locked':
      return 'This website belongs to an Aakaar account. Sign in with that account to open it.';
    case 'not_found':
      if (context === 'suggest')
        return "Question suggestions aren't available for this version yet.";
      if (context === 'load') return "We couldn't find this site.";
      return GENERIC;
    default:
      return err.message || GENERIC;
  }
}
