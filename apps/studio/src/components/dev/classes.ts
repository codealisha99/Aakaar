import { cx } from '../ui';
import type { StatusTone } from './format';

/** Class recipes for the developer console. Tokens are the `dv-*` colours in app/globals.css. */

export const h1 = 'font-display text-[clamp(30px,4vw,44px)] font-extrabold wdth-82 tracking-[-0.025em] leading-[1.05]';

export const toneText: Record<StatusTone, string> = {
  ok: 'text-dv-ok',
  busy: 'text-marigold',
  bad: 'text-dv-bad',
};

type ButtonVariant = 'default' | 'ghost' | 'primary';
type ButtonSize = 'md' | 'sm' | 'block';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  default: 'bg-dv-raised text-dv-text shadow-[inset_0_0_0_1px_var(--color-dv-line-strong)] hover:bg-dv-raised-hover',
  ghost: 'bg-transparent text-dv-text shadow-[inset_0_0_0_1px_var(--color-dv-line-strong)] hover:bg-dv-raised-hover',
  primary: cx(
    'bg-marigold text-ink shadow-press-marigold hover:bg-marigold-light hover:shadow-glow-marigold',
    'disabled:cursor-progress disabled:bg-dv-raised disabled:text-dv-muted disabled:shadow-none',
  ),
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: 'min-h-10 rounded-[11px] px-4 text-sm',
  sm: 'min-h-8 rounded-[9px] px-3 text-[13px]',
  block: 'min-h-[46px] w-full rounded-[11px] px-4 text-sm',
};

export function dvButton(variant: ButtonVariant = 'default', size: ButtonSize = 'md'): string {
  return cx(
    'inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold leading-none',
    'transition-[translate,scale,background-color,box-shadow] duration-200 ease-spring',
    'hover:not-disabled:-translate-y-px active:not-disabled:translate-y-px active:not-disabled:scale-[0.98]',
    BUTTON_VARIANTS[variant],
    BUTTON_SIZES[size],
  );
}

export function dvInput({ mono = false, padRight = false } = {}): string {
  return cx(
    'w-full rounded-md border border-dv-line-strong bg-dv-sunk py-[9px] pl-3 font-normal text-dv-text',
    padRight ? 'pr-[110px]' : 'pr-3',
    mono ? 'font-mono text-[12.5px] leading-[1.45]' : 'text-sm leading-[1.45]',
    'transition-[border-color,box-shadow] duration-200 placeholder:text-dv-dim',
    'focus:border-marigold focus:shadow-[0_0_0_3px_rgb(247_179_43/0.18)] focus:outline-none',
  );
}

export const fieldLabel =
  'grid gap-1.5 text-[13px] font-semibold text-dv-label [&_em]:ml-1 [&_em]:font-normal [&_em]:not-italic [&_em]:text-dv-muted';

export const callout = cx(
  'mb-5 rounded-lg border border-dv-bad/35 bg-dv-bad/8 px-[18px] py-4 text-[#ffd5cf]',
  '[&_strong]:block [&_strong]:text-white [&_p]:mt-1.5 [&_p]:mb-3 [&_p:last-child]:mb-0',
);

export const note =
  'mb-3.5 rounded-md border-l-[3px] border-marigold bg-marigold/7 px-3.5 py-2.5 text-[13.5px] text-[#ffe3a8]';

export const empty =
  'rounded-[12px] border border-dashed border-dv-line-strong p-7 text-center text-dv-muted [&_p:not(:last-child)]:mb-3';

export const emptyBusy = cx(empty, 'flex items-center justify-center gap-3');

export const spinner = 'size-[18px] shrink-0 animate-spinner rounded-full border-2 border-dv-line-strong border-t-marigold';

export const codeBlock =
  'overflow-auto rounded-md border border-dv-line bg-dv-code px-3.5 py-3 font-mono text-xs leading-[1.6] text-[#d8d9f0] [tab-size:2]';

/** Tab-like links and toggle buttons (section nav, segmented controls). */
export const tab = 'rounded-[8px] font-medium leading-[1.3] transition-colors duration-200';
export const tabIdle = 'text-dv-muted hover:bg-dv-raised hover:text-dv-text';
