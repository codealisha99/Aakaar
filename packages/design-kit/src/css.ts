import { contrastRatio } from './contrast.js';
import type { FontSpec, PresetColors, StylePreset } from './types.js';

const MIN_VIEWPORT_PX = 360;
const MAX_VIEWPORT_PX = 1280;
const ROOT_PX = 16;
const DEFAULT_MONO = "ui-monospace, 'SFMono-Regular', Menlo, monospace";

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Fluid size that grows linearly from minRem at 360px to maxRem at 1280px. */
export function fluid(minRem: number, maxRem: number): string {
  if (minRem === maxRem) return `${round(maxRem)}rem`;
  const slope = ((maxRem - minRem) * ROOT_PX) / (MAX_VIEWPORT_PX - MIN_VIEWPORT_PX);
  const interceptRem = minRem - (slope * MIN_VIEWPORT_PX) / ROOT_PX;
  return `clamp(${round(minRem)}rem, ${round(interceptRem)}rem + ${round(slope * 100)}vw, ${round(maxRem)}rem)`;
}

/** Type steps -1..6: body is step 0, headings climb the preset's modular scale. */
export function typeSteps(base: number, ratio: number): Record<string, string> {
  const steps: Record<string, string> = {};
  for (let n = -1; n <= 6; n++) {
    const max = base * ratio ** n;
    // Headings shrink harder on small screens than body text does.
    const min = n <= 0 ? max : base * ratio ** (n * 0.62);
    steps[`--k-step-${n}`] = fluid(min, max);
  }
  return steps;
}

function fontStack(font: FontSpec | undefined, fallback: string): string {
  return font ? `'${font.family}', ${font.fallback}` : fallback;
}

/** Hard offset shadows (no blur) read as "graphic" and are reused on buttons. */
function isHardShadow(shadow: string): boolean {
  return /^-?\d+(\.\d+)?px\s+-?\d+(\.\d+)?px\s+0(px)?\s+#/.test(shadow.trim());
}

const LARGE_TEXT_CONTRAST = 3;

/**
 * Accent colour safe for coloured text (headline emphasis, links) on the background.
 * Many presets use a pale accent as a fill (butter, mint, peach); fall back to primary, then ink.
 */
export function accentTextColor(c: PresetColors): string {
  const ok = (color: string) => (contrastRatio(color, c.bg) ?? LARGE_TEXT_CONTRAST) >= LARGE_TEXT_CONTRAST;
  if (ok(c.accent)) return c.accent;
  if (ok(c.primary)) return c.primary;
  return c.ink;
}

/** Always-dark and always-light colours for overlays and dark bands in any preset. */
export function shadeColors(c: PresetColors): {
  shade: string;
  onShade: string;
  shadePrimary: string;
  shadeOnPrimary: string;
} {
  const darkFirst = c.ink.startsWith('#') && c.bg.startsWith('#') && luminanceOrder(c.ink, c.bg);
  const [shade, onShade] = darkFirst ? [c.ink, c.bg] : [c.bg, c.ink];
  // A primary button must stand out on the shade; otherwise use the light colour.
  const primaryOk = (contrastRatio(c.primary, shade) ?? LARGE_TEXT_CONTRAST) >= LARGE_TEXT_CONTRAST;
  return {
    shade,
    onShade,
    shadePrimary: primaryOk ? c.primary : onShade,
    shadeOnPrimary: primaryOk ? c.onPrimary : shade,
  };
}

/** True when a is darker than b. */
function luminanceOrder(a: string, b: string): boolean {
  const ratioToBlack = (hex: string) => contrastRatio(hex, '#000000') ?? 0;
  return ratioToBlack(a) < ratioToBlack(b);
}

/** Every CSS custom property a preset defines, as a plain record. */
export function presetVariables(preset: StylePreset): Record<string, string> {
  const { colors: c, type: t, shape: s, space: sp, motion: m, fonts: f } = preset;
  return {
    '--k-bg': c.bg,
    '--k-surface': c.surface,
    '--k-surface-2': c.surface2,
    '--k-ink': c.ink,
    '--k-ink-muted': c.inkMuted,
    '--k-line': c.line,
    '--k-primary': c.primary,
    '--k-on-primary': c.onPrimary,
    '--k-accent': c.accent,
    '--k-on-accent': c.onAccent,
    '--k-accent-text': accentTextColor(c),
    '--k-shade': shadeColors(c).shade,
    '--k-on-shade': shadeColors(c).onShade,
    '--k-shade-primary': shadeColors(c).shadePrimary,
    '--k-shade-on-primary': shadeColors(c).shadeOnPrimary,
    '--k-font-display': fontStack(f.display, 'serif'),
    '--k-font-body': fontStack(f.body, 'sans-serif'),
    '--k-font-mono': fontStack(f.mono, DEFAULT_MONO),
    '--k-display-weight': String(t.displayWeight),
    '--k-display-tracking': t.displayTracking,
    '--k-display-leading': String(t.displayLeading),
    '--k-display-transform': t.displayTransform,
    '--k-display-style': t.displayStyle,
    '--k-body-leading': String(t.bodyLeading),
    ...typeSteps(t.base, t.ratio),
    '--k-step-mega': 'clamp(3.25rem, 12.5vw, 13rem)',
    '--k-radius': s.radius,
    '--k-radius-lg': s.radiusLg,
    '--k-btn-radius': s.buttonRadius,
    '--k-border': s.borderWidth,
    '--k-shadow': s.shadow,
    '--k-btn-shadow': isHardShadow(s.shadow) ? s.shadow : 'none',
    '--k-section': sp.section,
    '--k-container': sp.container,
    '--k-gutter': sp.gutter,
    '--k-ease': m.ease,
    '--k-dur': m.duration,
  };
}

/** `:root { ... }` block for a preset. */
export function presetToCss(preset: StylePreset): string {
  const lines = Object.entries(presetVariables(preset)).map(([k, v]) => `  ${k}: ${v};`);
  return `/* Aakaar design kit preset: ${preset.name} (${preset.id}) */\n:root {\n  color-scheme: ${preset.scheme};\n${lines.join('\n')}\n}\n`;
}

function familyParam(font: FontSpec): string {
  const name = font.family.replace(/ /g, '+');
  const weights = [...new Set(font.weights)].sort((a, b) => a - b);
  if (font.italic) {
    const pairs = [...weights.map((w) => `0,${w}`), ...weights.map((w) => `1,${w}`)];
    return `family=${name}:ital,wght@${pairs.join(';')}`;
  }
  return `family=${name}:wght@${weights.join(';')}`;
}

/** Google Fonts stylesheet URL loading every face the preset uses. */
export function googleFontsUrl(preset: StylePreset): string {
  const fonts = [preset.fonts.display, preset.fonts.body, preset.fonts.mono].filter(
    (font): font is FontSpec => Boolean(font)
  );
  const unique = fonts.filter((font, i) => fonts.findIndex((o) => o.family === font.family) === i);
  const merged = unique.map((font) => {
    const same = fonts.filter((o) => o.family === font.family);
    return {
      ...font,
      weights: same.flatMap((o) => o.weights),
      italic: same.some((o) => o.italic),
    };
  });
  return `https://fonts.googleapis.com/css2?${merged.map(familyParam).join('&')}&display=swap`;
}

/** The <link> tags a page needs in <head> for the preset's fonts. */
export function fontLinkTags(preset: StylePreset): string {
  return [
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    `<link rel="stylesheet" href="${googleFontsUrl(preset)}">`,
  ].join('\n');
}
