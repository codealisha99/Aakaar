import { artDataUri, type ArtKind, ART_KINDS } from './art.js';
import { SECTION_CATALOG, getSectionBrief, type SectionBrief } from './catalog.js';
import { fontLinkTags, presetToCss } from './css.js';
import { BASE_CSS, BASE_JS, SECTION_SOURCES } from './generated/sources.js';
import type { SectionCategory, StylePreset } from './types.js';

export interface SectionSource extends SectionBrief {
  /** The whole file: markup, then <style>, then optional <script>. */
  source: string;
  markup: string;
  css: string;
  js: string;
}

const STYLE_RE = /<style[^>]*>([\s\S]*?)<\/style>/gi;
const SCRIPT_RE = /<script[^>]*>([\s\S]*?)<\/script>/gi;

export function hasSectionFile(id: string): boolean {
  return Boolean(getSectionBrief(id) && SECTION_SOURCES[id]);
}

export function readSection(id: string): SectionSource {
  const brief = getSectionBrief(id);
  if (!brief) throw new Error(`Unknown section variant "${id}".`);
  const source = SECTION_SOURCES[id];
  if (!source) throw new Error(`Section variant "${id}" has no source; add sections/${brief.category}/${id}.html and run the bundle script.`);
  const css = [...source.matchAll(STYLE_RE)].map((m) => (m[1] ?? '').trim()).join('\n');
  const js = [...source.matchAll(SCRIPT_RE)].map((m) => (m[1] ?? '').trim()).join('\n');
  const markup = source.replace(STYLE_RE, '').replace(SCRIPT_RE, '').trim();
  return { ...brief, source, markup, css, js };
}

export function listSections(category?: SectionCategory): SectionBrief[] {
  return SECTION_CATALOG.filter((s) => !category || s.category === category);
}

export function readKitBase(): { css: string; js: string } {
  return { css: BASE_CSS, js: BASE_JS };
}

/** Image placeholders inside section markup: src="kit-art:portrait" or "kit-art:portrait:2". */
export const ART_PLACEHOLDER_RE = /kit-art:([a-z]+)(?::([\w-]+))?/g;

export type ArtResolver = (kind: ArtKind, seed: string) => string;

export function resolveArtPlaceholders(html: string, resolve: ArtResolver): string {
  return html.replace(ART_PLACEHOLDER_RE, (match, kind: string, seed?: string) =>
    (ART_KINDS as string[]).includes(kind) ? resolve(kind as ArtKind, seed ?? '0') : match
  );
}

export interface ComposeOptions {
  preset: StylePreset;
  sectionIds: string[];
  title?: string;
  lang?: string;
  /** How kit-art placeholders become URLs. Defaults to inline SVG data URIs. */
  resolveArt?: ArtResolver;
}

/** A complete, self-contained HTML page made of kit sections in a preset. */
export function composePage(options: ComposeOptions): string {
  const { preset, sectionIds } = options;
  const resolveArt: ArtResolver =
    options.resolveArt ?? ((kind, seed) => artDataUri(preset, { kind, seed }));
  const sections = sectionIds.map(readSection);
  const base = readKitBase();
  const render = (list: SectionSource[]) => list.map((s) => `<!-- ${s.id} -->\n${s.markup}`).join('\n\n');
  const header = sections.filter((s) => s.category === 'nav');
  const footer = sections.filter((s) => s.category === 'footer');
  const body = sections.filter((s) => s.category !== 'nav' && s.category !== 'footer');
  const markup = `${render(header)}\n<main id="main">\n${render(body)}\n</main>\n${render(footer)}`;
  const css = sections.map((s) => `/* ${s.id} */\n${s.css}`).join('\n\n');
  const js = sections.filter((s) => s.js).map((s) => `/* ${s.id} */\n${s.js}`).join('\n');
  return `<!doctype html>
<html lang="${options.lang ?? 'en'}" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${options.title ?? preset.name}</title>
${fontLinkTags(preset)}
<style>
${presetToCss(preset)}
${base.css}
${css}
</style>
</head>
<body>
<a class="k-btn k-skip" href="#main">Skip to content</a>
${resolveArtPlaceholders(markup, resolveArt)}
<script>
${base.js}
${js}
</script>
</body>
</html>
`;
}
