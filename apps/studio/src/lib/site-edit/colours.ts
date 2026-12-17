/** Colour custom properties declared in a site's `:root` / `html` blocks, edited as plain 6-digit hex. */

export interface ColourVariable {
  /** Full custom property name, e.g. `--k-primary`. */
  name: string;
  /** Lowercase `#rrggbb`. */
  hex: string;
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const RGB_RE = /^rgb\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})\s*\)$/i;
const HSL_RE = /^hsl\(\s*(\d+(?:\.\d+)?)(?:deg)?[,\s]+(\d+(?:\.\d+)?)%[,\s]+(\d+(?:\.\d+)?)%\s*\)$/i;

/** Matches `:root {…}` / `html {…}` blocks, not `.html {…}` or `<html>`. Blocks are not nested. */
const ROOT_BLOCK_RE = /((?<![\w.#-])(?::root|html)\s*)\{([^{}]*)\}/gi;
const DECL_RE = /(--[\w-]+)(\s*:\s*)([^;{}]+)/g;

const LABELS: Record<string, string> = {
  bg: 'Page background',
  surface: 'Card background',
  'surface-2': 'Secondary background',
  ink: 'Text',
  'ink-muted': 'Muted text',
  line: 'Lines and borders',
  primary: 'Brand colour',
  'on-primary': 'Text on brand colour',
  accent: 'Accent',
  'on-accent': 'Text on accent',
  'accent-text': 'Accent text',
  shade: 'Dark section background',
  'on-shade': 'Text on dark sections',
  'shade-primary': 'Brand colour on dark sections',
  'shade-on-primary': 'Text on dark brand colour',
};

/** `#rgb`, `#rrggbb`, opaque `rgb()` or `hsl()` → lowercase `#rrggbb`; anything else (vars, alpha, keywords) → null. */
export function toHex(value: string): string | null {
  const v = value.trim();
  const hex = HEX_RE.exec(v);
  if (hex) {
    const digits = hex[1]!.toLowerCase();
    const full = digits.length === 3 ? digits.replace(/./g, (c) => c + c) : digits;
    return `#${full}`;
  }
  const rgb = RGB_RE.exec(v);
  if (rgb) {
    const [r = 0, g = 0, b = 0] = rgb.slice(1, 4).map(Number);
    if (r > 255 || g > 255 || b > 255) return null;
    return rgbToHex(r, g, b);
  }
  const hsl = HSL_RE.exec(v);
  if (hsl) {
    const [h = 0, s = 0, l = 0] = hsl.slice(1, 4).map(Number);
    return hslToHex(h, s / 100, l / 100);
  }
  return null;
}

/** Accepts `#abc`, `abc` or `#aabbcc` from a text box; returns `#rrggbb` or null. */
export function normaliseHexInput(text: string): string | null {
  const m = HEX_RE.exec(text.trim());
  return m ? toHex(`#${m[1]}`) : null;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const sector = Math.floor(hue / 60) % 6;
  const sectors: Array<[number, number, number]> = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [r, g, b] = sectors[sector]!;
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * Colour variables across all sources (CSS files and HTML pages). When a name is declared more than once,
 * the last declaration wins (cascade order), and it is only listed if that winning value is a plain colour.
 */
export function parseColourVariables(sources: readonly string[]): ColourVariable[] {
  const winners = new Map<string, string | null>();
  for (const source of sources) {
    for (const block of source.matchAll(ROOT_BLOCK_RE)) {
      for (const decl of block[2]!.matchAll(DECL_RE)) {
        winners.set(decl[1]!, toHex(decl[3]!));
      }
    }
  }
  return [...winners.entries()]
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .map(([name, hex]) => ({ name, hex }));
}

/** Rewrites only the matching declarations inside `:root` / `html` blocks; everything else is untouched. */
export function rewriteColourVariables(source: string, updates: Readonly<Record<string, string>>): string {
  return source.replace(ROOT_BLOCK_RE, (_block, head: string, body: string) => {
    const nextBody = body.replace(DECL_RE, (decl, name: string, colon: string, value: string) => {
      const next = updates[name];
      return next === undefined ? decl : `${name}${colon}${next}`;
    });
    return `${head}{${nextBody}}`;
  });
}

export function colourLabel(name: string): string {
  const key = name.replace(/^--k-/, '');
  return LABELS[key] ?? key.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
