import { EXPRESSIVE_PRESETS } from './presets/expressive.js';
import { SANS_PRESETS } from './presets/sans.js';
import { SERIF_PRESETS } from './presets/serif.js';
import type { StylePreset } from './types.js';

export * from './types.js';
export * from './catalog.js';
export * from './css.js';
export * from './art.js';
export * from './sections.js';
export * from './contrast.js';
export * from './guide.js';
export * from './site-files.js';
export * from './photos.js';

export const STYLE_PRESETS: readonly StylePreset[] = [
  ...SERIF_PRESETS,
  ...SANS_PRESETS,
  ...EXPRESSIVE_PRESETS,
];

export function getPreset(id: string): StylePreset | undefined {
  return STYLE_PRESETS.find((p) => p.id === id);
}

export function requirePreset(id: string): StylePreset {
  const preset = getPreset(id);
  if (!preset) {
    throw new Error(`Unknown style preset "${id}". Known: ${STYLE_PRESETS.map((p) => p.id).join(', ')}`);
  }
  return preset;
}
