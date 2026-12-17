import { ART_KINDS, generateArt } from './art.js';
import { contrastRatio } from './contrast.js';
import { googleFontsUrl, presetToCss } from './css.js';
import { ART_SEEDS, KIT_SITE_FILES, knownVariantIds } from './guide.js';
import { readKitBase, readSection } from './sections.js';
import type { PresetColors, StylePreset } from './types.js';

/** The colour tokens a DesignSpecification carries (subset of its schema). */
export interface SpecColorTokens {
  primary?: string;
  accent?: string;
  background?: string;
  surface?: string;
  textPrimary?: string;
  textSecondary?: string;
}

const MIN_TEXT_CONTRAST = 4.5;

/** Pick whichever of two candidates reads better on the background. */
function readableOn(background: string, a: string, b: string): string {
  return (contrastRatio(background, a) ?? 0) >= (contrastRatio(background, b) ?? 0) ? a : b;
}

/**
 * The preset re-coloured with the designer's tokens. Overrides that would make body
 * text unreadable are ignored, and on-colours are recomputed for new fills.
 */
export function applySpecColors(preset: StylePreset, tokens: SpecColorTokens): StylePreset {
  const base = preset.colors;
  const bg = tokens.background ?? base.bg;
  const ink = tokens.textPrimary ?? base.ink;
  const inkOk = (contrastRatio(bg, ink) ?? MIN_TEXT_CONTRAST) >= MIN_TEXT_CONTRAST;
  const muted = tokens.textSecondary ?? base.inkMuted;
  const mutedOk = (contrastRatio(bg, muted) ?? MIN_TEXT_CONTRAST) >= MIN_TEXT_CONTRAST;
  const colors: PresetColors = {
    ...base,
    bg: inkOk ? bg : base.bg,
    surface: tokens.surface ?? base.surface,
    ink: inkOk ? ink : base.ink,
    inkMuted: inkOk && mutedOk ? muted : base.inkMuted,
    primary: tokens.primary ?? base.primary,
    accent: tokens.accent ?? base.accent,
  };
  return {
    ...preset,
    colors: {
      ...colors,
      onPrimary: tokens.primary ? readableOn(colors.primary, colors.bg, colors.ink) : base.onPrimary,
      onAccent: tokens.accent ? readableOn(colors.accent, colors.bg, colors.ink) : base.onAccent,
    },
  };
}

export interface KitSiteOptions {
  /** Section variants the site uses; their CSS/JS is written to kit/sections.{css,js}. */
  sectionIds?: string[];
  /** Appended to preset.css (e.g. brand tokens the preset has no slot for). */
  extraVariables?: Record<string, string>;
}

/** Every kit file a generated site starts with, keyed by workspace-relative path. */
export function kitSiteFiles(preset: StylePreset, options: KitSiteOptions = {}): Record<string, string> {
  const base = readKitBase();
  const sections = knownVariantIds(options.sectionIds ?? []).map(readSection);
  const header = `/* Fonts: add to <head>\n<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="${googleFontsUrl(preset)}">\n*/\n`;
  const art = Object.fromEntries(
    ART_KINDS.flatMap((kind) =>
      ART_SEEDS.map((seed) => [`${KIT_SITE_FILES.artDir}/${kind}-${seed}.svg`, generateArt(preset, { kind, seed })])
    )
  );
  return {
    [KIT_SITE_FILES.presetCss]: header + presetToCss(preset) + extraBlock(options.extraVariables ?? {}),
    [KIT_SITE_FILES.baseCss]: base.css,
    [KIT_SITE_FILES.baseJs]: base.js,
    [KIT_SITE_FILES.sectionsCss]: sections.map((s) => `/* ${s.id} */\n${s.css}`).join('\n\n') + '\n',
    [KIT_SITE_FILES.sectionsJs]: sections.filter((s) => s.js).map((s) => `/* ${s.id} */\n${s.js}`).join('\n') + '\n',
    ...art,
  };
}

function extraBlock(vars: Record<string, string>): string {
  const lines = Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`);
  return lines.length ? `:root {\n${lines.join('\n')}\n}\n` : '';
}
