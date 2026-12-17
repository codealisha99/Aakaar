'use client';

import type { ReactNode } from 'react';
import { useRequireSession } from '../../lib/account';

/** Renders its children only for signed-in visitors; everyone else goes to sign-up and comes back. */
export function RequireSession({ children }: { children: ReactNode }) {
  return useRequireSession() ? children : null;
}
