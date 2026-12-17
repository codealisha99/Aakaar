import type { Metadata } from 'next';
import { AuthForm } from '../../components/account/AuthForm';

export const metadata: Metadata = { title: 'Sign in — Aakaar' };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  return <AuthForm initialMode={mode === 'signup' ? 'signup' : 'signin'} />;
}
