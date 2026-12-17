import type { ArtStyle, PresetColors, StylePreset } from './types.js';

/**
 * Generated stand-in artwork: abstract, on-palette SVGs used when a business
 * has no photography. Owned by us, so there is no licensing to track.
 */

export type ArtKind = 'landscape' | 'portrait' | 'square' | 'wide' | 'tall';

export const ART_SIZES: Record<ArtKind, { w: number; h: number }> = {
  landscape: { w: 1600, h: 1000 },
  portrait: { w: 1200, h: 1500 },
  square: { w: 1200, h: 1200 },
  wide: { w: 2100, h: 900 },
  tall: { w: 1000, h: 1500 },
};

type Rand = () => number;

function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const pick = <T>(rand: Rand, items: readonly T[]): T => items[Math.floor(rand() * items.length)] as T;

/** Opaque colour only; rgba surfaces (glass presets) fall back to ink-based tones. */
function solid(color: string, fallback: string): string {
  return color.startsWith('rgba') ? fallback : color;
}

function grain(id: string, opacity: number): { def: string; layer: string } {
  return {
    def: `<filter id="${id}"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${opacity} 0"/></filter>`,
    layer: `<rect width="100%" height="100%" filter="url(#${id})"/>`,
  };
}

/** Smooth closed blob through n jittered polar points (Catmull-Rom to Bezier). */
function blobPath(rand: Rand, cx: number, cy: number, r: number, n = 7, jitter = 0.28): string {
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (1 - jitter / 2 + rand() * jitter);
    return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr] as const;
  });
  const at = (i: number) => pts[(i + n) % n] as readonly [number, number];
  let d = `M${r1(at(0)[0])},${r1(at(0)[1])}`;
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${r1(c1[0]!)},${r1(c1[1]!)} ${r1(c2[0]!)},${r1(c2[1]!)} ${r1(p2[0])},${r1(p2[1])}`;
  }
  return `${d}Z`;
}

type Painter = (w: number, h: number, c: PresetColors, rand: Rand) => { defs: string; body: string };

const paperShapes: Painter = (w, h, c, rand) => {
  const g = grain('g', 0.22);
  const m = Math.min(w, h);
  const shapes = [
    `<circle cx="${r1(w * (0.62 + rand() * 0.15))}" cy="${r1(h * (0.35 + rand() * 0.2))}" r="${r1(m * 0.32)}" fill="${c.accent}"/>`,
    `<rect x="${r1(w * 0.08)}" y="${r1(h * (0.45 + rand() * 0.1))}" width="${r1(w * 0.46)}" height="${r1(h * 0.62)}" rx="${r1(m * 0.02)}" fill="${solid(c.primary, c.ink)}" transform="rotate(${r1(-8 + rand() * 6)} ${r1(w * 0.3)} ${r1(h * 0.7)})"/>`,
    `<path d="M${r1(w * 0.12)},${r1(h * 0.42)} a${r1(m * 0.2)},${r1(m * 0.2)} 0 0 1 ${r1(m * 0.4)},0 z" fill="${solid(c.surface, c.bg)}"/>`,
    `<circle cx="${r1(w * 0.85)}" cy="${r1(h * 0.82)}" r="${r1(m * 0.05)}" fill="${c.ink}"/>`,
  ];
  return {
    defs: g.def,
    body: `<rect width="100%" height="100%" fill="${solid(c.surface2, c.ink)}"/>${shapes.join('')}${g.layer}`,
  };
};

const softGradient: Painter = (w, h, c, rand) => {
  const g = grain('g', 0.18);
  const m = Math.max(w, h);
  const orbs = [c.accent, solid(c.primary, c.ink), solid(c.surface, c.bg), c.accent]
    .map((fill, i) => `<circle cx="${r1(w * rand())}" cy="${r1(h * rand())}" r="${r1(m * (0.28 + i * 0.05))}" fill="${fill}" opacity="${0.55 + rand() * 0.3}"/>`)
    .join('');
  return {
    defs: `<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${r1(m * 0.09)}"/></filter>${g.def}`,
    body: `<rect width="100%" height="100%" fill="${solid(c.surface2, c.bg)}"/><g filter="url(#b)">${orbs}</g>${g.layer}`,
  };
};

const geometricBlocks: Painter = (w, h, c, rand) => {
  const cols = 4;
  const rows = Math.max(2, Math.round((h / w) * cols));
  const cw = w / cols;
  const ch = h / rows;
  const palette = [c.accent, solid(c.primary, c.ink), c.ink, solid(c.surface2, c.bg), c.bg];
  let body = `<rect width="100%" height="100%" fill="${c.bg}"/>`;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const fill = pick(rand, palette);
      const shape = Math.floor(rand() * 4);
      const px = r1(x * cw);
      const py = r1(y * ch);
      body += `<rect x="${px}" y="${py}" width="${r1(cw)}" height="${r1(ch)}" fill="${pick(rand, palette)}"/>`;
      if (shape === 0) body += `<circle cx="${r1(px + cw / 2)}" cy="${r1(py + ch / 2)}" r="${r1(Math.min(cw, ch) * 0.42)}" fill="${fill}"/>`;
      if (shape === 1) body += `<path d="M${px},${py} h${r1(cw)} a${r1(cw)},${r1(ch)} 0 0 1 -${r1(cw)},${r1(ch)} z" fill="${fill}"/>`;
      if (shape === 2) body += `<path d="M${px},${r1(py + ch)} L${r1(px + cw)},${py} L${r1(px + cw)},${r1(py + ch)} z" fill="${fill}"/>`;
    }
  }
  return { defs: '', body };
};

const organicBlobs: Painter = (w, h, c, rand) => {
  const g = grain('g', 0.16);
  const m = Math.min(w, h);
  const blobs = [
    `<path d="${blobPath(rand, w * 0.38, h * 0.55, m * 0.42)}" fill="${c.accent}"/>`,
    `<path d="${blobPath(rand, w * 0.7, h * 0.35, m * 0.26)}" fill="${solid(c.primary, c.ink)}" opacity="0.9"/>`,
    `<path d="${blobPath(rand, w * 0.78, h * 0.78, m * 0.14)}" fill="${solid(c.surface, c.bg)}"/>`,
  ];
  const dots = Array.from({ length: 14 }, () => `<circle cx="${r1(w * rand())}" cy="${r1(h * rand())}" r="${r1(m * 0.008)}" fill="${c.ink}" opacity="0.5"/>`).join('');
  return { defs: g.def, body: `<rect width="100%" height="100%" fill="${solid(c.surface2, c.bg)}"/>${blobs.join('')}${dots}${g.layer}` };
};

const contourLines: Painter = (w, h, c, rand) => {
  const m = Math.max(w, h);
  const cx = w * (0.3 + rand() * 0.4);
  const cy = h * (0.3 + rand() * 0.4);
  const rings = Array.from({ length: 22 }, (_, i) => `<path d="${blobPath(rand, cx, cy, m * 0.04 + i * m * 0.035, 9, 0.18)}" fill="none" stroke="${i % 5 === 0 ? c.accent : c.ink}" stroke-opacity="${i % 5 === 0 ? 0.9 : 0.22}" stroke-width="${i % 5 === 0 ? 2.5 : 1.25}"/>`).join('');
  return { defs: '', body: `<rect width="100%" height="100%" fill="${solid(c.surface2, c.bg)}"/>${rings}` };
};

const halftone: Painter = (w, h, c, rand) => {
  const step = Math.round(Math.min(w, h) / 34);
  const fx = w * (0.25 + rand() * 0.5);
  const fy = h * (0.25 + rand() * 0.5);
  const maxD = Math.hypot(w, h) * 0.55;
  let dots = '';
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2 + ((y / step) % 2) * (step / 2); x < w; x += step) {
      const t = 1 - Math.min(1, Math.hypot(x - fx, y - fy) / maxD);
      const r = step * 0.5 * t ** 1.4;
      if (r > 0.6) dots += `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}"/>`;
    }
  }
  return {
    defs: '',
    body: `<rect width="100%" height="100%" fill="${solid(c.surface2, c.bg)}"/><circle cx="${r1(w * 0.78)}" cy="${r1(h * 0.28)}" r="${r1(Math.min(w, h) * 0.2)}" fill="${c.accent}"/><g fill="${c.ink}">${dots}</g>`,
  };
};

const glowOrbs: Painter = (w, h, c, rand) => {
  const m = Math.max(w, h);
  const colours = ['#7C5CFF', c.accent, solid(c.primary, '#7C5CFF'), '#2DD4BF'];
  const orbs = colours.map((fill, i) => `<circle cx="${r1(w * (0.2 + rand() * 0.6))}" cy="${r1(h * (0.2 + rand() * 0.6))}" r="${r1(m * (0.16 + i * 0.03))}" fill="${fill}" opacity="${0.5 + rand() * 0.35}"/>`).join('');
  const g = grain('g', 0.12);
  return {
    defs: `<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${r1(m * 0.07)}"/></filter>${g.def}`,
    body: `<rect width="100%" height="100%" fill="${c.bg}"/><g filter="url(#b)">${orbs}</g>${g.layer}`,
  };
};

const inkWash: Painter = (w, h, c, rand) => {
  const m = Math.min(w, h);
  const strokes = Array.from({ length: 3 }, (_, i) => `<path d="${blobPath(rand, w * (0.3 + i * 0.2), h * (0.45 + rand() * 0.2), m * (0.32 - i * 0.07), 8, 0.5)}" fill="${c.ink}" opacity="${0.18 + i * 0.12}"/>`).join('');
  return {
    defs: `<filter id="w"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="${Math.floor(rand() * 99)}"/><feDisplacementMap in="SourceGraphic" scale="${r1(m * 0.12)}"/><feGaussianBlur stdDeviation="${r1(m * 0.012)}"/></filter>${grain('g', 0.14).def}`,
    body: `<rect width="100%" height="100%" fill="${solid(c.surface2, c.bg)}"/><g filter="url(#w)">${strokes}</g><rect x="${r1(w * 0.8)}" y="${r1(h * 0.12)}" width="${r1(m * 0.06)}" height="${r1(m * 0.06)}" fill="${c.accent}"/>${grain('g', 0.14).layer}`,
  };
};

const PAINTERS: Record<ArtStyle, Painter> = {
  'paper-shapes': paperShapes,
  'soft-gradient': softGradient,
  'geometric-blocks': geometricBlocks,
  'organic-blobs': organicBlobs,
  'contour-lines': contourLines,
  halftone,
  'glow-orbs': glowOrbs,
  'ink-wash': inkWash,
};

export interface ArtOptions {
  kind?: ArtKind;
  /** Any string; the same seed always gives the same picture. */
  seed?: string;
  /** Override the preset's art style. */
  style?: ArtStyle;
}

/** A standalone SVG document in the preset's palette and art style. */
export function generateArt(preset: StylePreset, options: ArtOptions = {}): string {
  const kind = options.kind ?? 'landscape';
  const { w, h } = ART_SIZES[kind];
  const style = options.style ?? preset.imagery.art;
  const rand = mulberry32(hashSeed(`${preset.id}:${kind}:${style}:${options.seed ?? ''}`));
  const { defs, body } = PAINTERS[style](w, h, preset.colors, rand);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>`;
}

export function artDataUri(preset: StylePreset, options: ArtOptions = {}): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(generateArt(preset, options))}`;
}

export const ART_KINDS = Object.keys(ART_SIZES) as ArtKind[];
