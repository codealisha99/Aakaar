/**
 * Shared Tailwind class recipes for the studio's primitives (buttons, fields, cards…).
 * Tokens live in app/globals.css (@theme). Compose with `cx`; there is no class merging,
 * so never pass a utility that fights one the recipe already sets — add a variant here instead.
 */

export const cx = (...parts: Array<string | false | null | undefined>): string => parts.filter(Boolean).join(' ');

export const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive';

export const srOnly = 'sr-only';

export const container = 'mx-auto w-full max-w-[1160px] px-6';

export const display =
  'font-display font-extrabold wdth-82 tracking-[-0.025em] leading-[1.02] text-balance [&_em]:not-italic [&_em]:marker';

export const eyebrow = 'mb-3 text-sm font-semibold text-ink-2';

export const card = 'rounded-lg border border-line bg-paper';

export const kbd = 'rounded-[4px] border border-line bg-paper px-1.5 py-0.5 font-mono text-[11px] text-ink-muted';

export const alert =
  'flex items-start gap-2.5 rounded-md border border-danger/20 bg-danger-soft px-3.5 py-3 text-sm font-medium text-danger';

export const noticeText = 'm-0 text-[13px] leading-normal text-ink-2';
export const errorText = 'm-0 text-[13px] leading-normal text-danger';

// ---------- Buttons ----------

type ButtonVariant = 'primary' | 'olive' | 'marigold' | 'ghost' | 'text';
type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE = cx(
  // Border colour is set per variant: a base `border-transparent` would beat the ghost's colour in the generated CSS.
  'group/btn inline-flex items-center justify-center gap-2.5 whitespace-nowrap border no-underline',
  // Tailwind v4's translate-*/scale-* set the `translate`/`scale` properties, not `transform`.
  'transition-[background-color,border-color,box-shadow,color,translate,scale] duration-200 ease-out',
  'hover:not-disabled:-translate-y-px active:not-disabled:translate-y-px active:not-disabled:scale-[0.98] active:duration-75',
  'disabled:cursor-not-allowed disabled:opacity-55 [-webkit-tap-highlight-color:transparent]',
  focusRing,
);

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-ink text-white shadow-press hover:not-disabled:bg-ink-deep hover:not-disabled:shadow-halo',
  olive: 'border-transparent bg-olive text-white shadow-press hover:not-disabled:bg-olive-hover',
  marigold:
    'border-transparent bg-marigold text-ink shadow-press-marigold hover:not-disabled:bg-marigold-light hover:not-disabled:shadow-glow-marigold',
  ghost: 'border-line-strong bg-transparent text-ink hover:not-disabled:border-ink hover:not-disabled:bg-surface',
  text: 'border-transparent bg-transparent text-ink-2 hover:not-disabled:text-ink',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-[34px] rounded-[11px] py-1.5 text-[12.5px] font-medium',
  md: 'min-h-11 rounded-lg py-2.5 text-[14.5px] font-semibold',
  lg: 'min-h-[54px] rounded-2xl py-3.5 text-base font-semibold',
};

const BUTTON_PADDING: Record<ButtonSize, string> = { sm: 'px-3', md: 'px-5', lg: 'px-7' };

export function button(variant: ButtonVariant = 'primary', size: ButtonSize = 'md'): string {
  // Text buttons keep a tight horizontal padding at every size.
  const padding = variant === 'text' ? 'px-3' : BUTTON_PADDING[size];
  return cx(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], padding);
}

/** A trailing → inside a `button()` that nudges right on hover. */
export const buttonArrow = 'transition-transform duration-200 ease-out group-hover/btn:translate-x-[3px]';

// ---------- Form fields ----------

const FIELD_STATES = cx(
  'transition-[border-color,box-shadow] duration-200 placeholder:text-ink-muted hover:border-ink/40',
  'focus:border-olive focus:shadow-ring-olive focus:outline-none',
  'aria-invalid:border-danger aria-invalid:shadow-ring-danger',
);

export const field = cx(
  'block w-full min-h-12 rounded-md border border-line-strong bg-paper px-4 py-3 text-base leading-[1.55]',
  FIELD_STATES,
);

/** Denser field for side panels and the workspace. */
export const fieldCompact = cx(
  'block w-full rounded-sm border border-line-strong bg-ivory px-3 py-2.5 text-sm leading-normal',
  FIELD_STATES,
);

export const fieldLabel = 'mb-2 block text-[13.5px] font-semibold';
export const fieldRequired = 'ml-1 text-clay';
export const fieldHint = 'mt-1.5 text-[12.5px] text-ink-muted';
export const fieldGrid = 'grid gap-4 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]';

// ---------- Chips & badges ----------

export const chip =
  'inline-flex items-center gap-2 rounded-full border border-line bg-paper px-3 py-[5px] text-[12.5px]';

type BadgeTone = 'neutral' | 'required' | 'ok';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'border-line text-ink-muted',
  required: 'border-clay/35 bg-clay/6 text-clay',
  ok: 'border-success/30 bg-success/7 text-success',
};

export function badge(tone: BadgeTone = 'neutral'): string {
  return cx('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-xs font-semibold', BADGE_TONES[tone]);
}
