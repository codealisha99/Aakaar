import type { Metadata } from 'next';
import { AuthForm } from '../../components/account/AuthForm';
import { safeNext } from '../../lib/routes';

export const metadata: Metadata = { title: 'Sign in — Aakaar' };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ mode?: string; next?: string }> }) {
  const { mode, next } = await searchParams;
  return <AuthForm initialMode={mode === 'signup' ? 'signup' : 'signin'} next={safeNext(next)} />;
}
