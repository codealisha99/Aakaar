'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { AakaarBrandMark } from '../AakaarBrandMark';
import { AccountError, getToken, signIn, signUp } from '../../lib/account';
import { alert, button, cx, display, field, fieldHint, fieldLabel, focusRing } from '../ui';

export type AuthMode = 'signin' | 'signup';

const COPY = {
  signin: {
    title: 'Welcome back.',
    lede: 'Sign in to see your websites and pick up where you left off.',
    submit: 'Sign in',
    busy: 'Signing in…',
  },
  signup: {
    title: 'Keep your websites in one place.',
    lede: 'Make a free account with your email. Every website you build will be saved here.',
    submit: 'Create my account',
    busy: 'Creating your account…',
  },
} as const;

// Three widths of one word: the brand's "shape" idea, animated once on load.
const SHAPES = [
  { w: 62, d: '0ms', tone: 'text-white' },
  { w: 112, d: '140ms', tone: 'text-marigold' },
  { w: 151, d: '280ms', tone: 'text-white/28' },
];

/** `next` must already be a safe same-site path (see safeNext). */
export function AuthForm({ initialMode, next }: { initialMode: AuthMode; next: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: 'email' | 'password' } | null>(null);
  const copy = COPY[mode];

  useEffect(() => {
    if (getToken()) router.replace(next);
  }, [router, next]);

  const switchTo = (target: AuthMode) => {
    setMode(target);
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (mode === 'signup' && password.length < 8) {
      setError({ message: 'Use at least 8 characters for your password.', field: 'password' });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signup') await signUp({ name, email, password });
      else await signIn({ email, password });
      router.push(next);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong. Please try again.';
      const status = err instanceof AccountError ? err.status : null;
      setError({ message, field: status === 409 || status === 400 ? 'email' : status === 401 ? 'password' : undefined });
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-ivory md:grid-cols-[1fr_1.1fr]">
      <section className="flex flex-col px-6 pt-7 pb-10 sm:px-[clamp(24px,6vw,88px)]">
        <span className="hidden md:block">
          <AakaarBrandMark compact />
        </span>
        <div className="my-auto w-full max-w-[400px] py-10 md:py-12">
          <h1 className={cx(display, 'mb-3 text-[clamp(36px,4.4vw,52px)]')}>{copy.title}</h1>
          <p className="mb-7 text-[16.5px] leading-[1.55] text-ink-2">{copy.lede}</p>

          <div role="group" aria-label="Choose how to continue" className="mb-6 grid grid-cols-2 rounded-lg bg-surface p-1">
            {(['signin', 'signup'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => switchTo(m)}
                className={cx(
                  'min-h-[42px] rounded-[11px] text-[14.5px] font-semibold text-ink-2 transition-[background-color,color,box-shadow] duration-200',
                  'aria-pressed:bg-paper aria-pressed:text-ink aria-pressed:shadow-[0_1px_2px_rgb(27_30_79/0.08),inset_0_0_0_1px_var(--color-line)]',
                  focusRing,
                )}
              >
                {m === 'signin' ? 'I have an account' : 'I’m new here'}
              </button>
            ))}
          </div>

          <form onSubmit={submit}>
            <div className="mb-5 grid gap-[18px]">
              {mode === 'signup' && (
                <div>
                  <label className={fieldLabel} htmlFor="acct-name">
                    Your name <span className="font-normal text-ink-muted">(optional)</span>
                  </label>
                  <input
                    id="acct-name"
                    className={field}
                    autoComplete="name"
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              )}
              <div>
                <label className={fieldLabel} htmlFor="acct-email">
                  Email address
                </label>
                <input
                  id="acct-email"
                  className={field}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  aria-invalid={error?.field === 'email' || undefined}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <label className={fieldLabel} htmlFor="acct-password">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="acct-password"
                    className={cx(field, 'pr-[76px]')}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'signup' ? 8 : undefined}
                    value={password}
                    aria-invalid={error?.field === 'password' || undefined}
                    aria-describedby={mode === 'signup' ? 'acct-password-hint' : undefined}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-pressed={showPassword}
                    className={cx(
                      'absolute top-1/2 right-2 min-h-[34px] -translate-y-1/2 rounded-[8px] px-2.5 text-[13px] font-semibold text-olive hover:bg-olive-soft',
                      focusRing,
                    )}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                    <span className="sr-only"> password</span>
                  </button>
                </div>
                {mode === 'signup' && (
                  <p id="acct-password-hint" className={fieldHint}>
                    At least 8 characters. A short sentence you will remember works well.
                  </p>
                )}
              </div>
            </div>

            {error && (
              <p role="alert" className={cx(alert, 'mb-[18px]')}>
                {error.message}
              </p>
            )}

            <button type="submit" className={cx(button('primary', 'lg'), 'w-full')} disabled={busy}>
              {busy ? copy.busy : copy.submit}
            </button>
          </form>

          <p className="mt-[18px] text-[13.5px] text-ink-muted">
            {mode === 'signin' ? 'New to Aakaar? ' : 'Already have an account? '}
            <button
              type="button"
              onClick={() => switchTo(mode === 'signin' ? 'signup' : 'signin')}
              className={cx('font-semibold text-olive underline underline-offset-[3px]', focusRing)}
            >
              {mode === 'signin' ? 'Create a free account' : 'Sign in'}
            </button>
          </p>
        </div>
      </section>

      {/* The one loud thing: the wordmark at three widths, because Aakaar means "shape". */}
      <aside
        className="relative order-first flex flex-col justify-between gap-8 overflow-hidden bg-ink px-6 py-7 text-white md:order-none md:p-[clamp(32px,5vw,64px)]"
      >
        {/* The mark is drawn for light backgrounds; recolour it for the ink panel. */}
        <span className="md:hidden [&_a]:text-white [&_rect]:fill-white/12">
          <AakaarBrandMark compact />
        </span>
        <p aria-hidden="true" className="m-0 grid font-display text-[clamp(48px,15vw,88px)] leading-[0.86] font-extrabold tracking-[-0.03em] md:text-[clamp(64px,9.5vw,148px)]">
          {SHAPES.map((s) => (
            <span
              key={s.w}
              className={cx('block animate-shape', s.tone)}
              style={{ fontVariationSettings: `'wdth' ${s.w}`, animationDelay: s.d }}
            >
              Aakaar
            </span>
          ))}
        </p>
        <p className="m-0 hidden max-w-[34ch] text-[17px] leading-[1.55] text-white/78 md:block">
          Aakaar means “shape”. Your account keeps every website you shape with us, and every change you ask for.
        </p>
      </aside>
    </div>
  );
}
