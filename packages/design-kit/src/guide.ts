import { ART_KINDS } from './art.js';
import { SECTION_CATALOG } from './catalog.js';
import { presetToCss } from './css.js';
import { readSection } from './sections.js';
import type { SectionCategory, StylePreset } from './types.js';

/** Files the workflow seeds into the generated site before the builder runs. */
export const KIT_SITE_FILES = {
  presetCss: 'kit/preset.css',
  baseCss: 'kit/base.css',
  baseJs: 'kit/base.js',
  sectionsCss: 'kit/sections.css',
  sectionsJs: 'kit/sections.js',
  artDir: 'assets/art',
} as const;

export const ART_SEEDS = ['1', '2', '3'] as const;

/** Compact preset menu for the designer's prompt. */
export function presetMenu(presets: readonly StylePreset[]): string {
  return presets
    .map((p) => `- ${p.id} — ${p.name} (${p.scheme}). ${p.summary} Best for: ${p.bestFor.join(', ')}. Avoid for: ${p.avoidFor.join(', ')}.`)
    .join('\n');
}

/** Compact section menu, optionally ranked by a preset's recommendations. */
export function sectionMenu(preset?: StylePreset): string {
  const categories = [...new Set(SECTION_CATALOG.map((s) => s.category))] as SectionCategory[];
  return categories
    .map((cat) => {
      const recommended = preset?.sections[cat] ?? [];
      const items = SECTION_CATALOG.filter((s) => s.category === cat)
        .sort((a, b) => rank(recommended, a.id) - rank(recommended, b.id))
        .map((s) => `  - ${s.id}${recommended.includes(s.id) ? ' ★' : ''}: ${s.brief}`);
      return `${cat}:\n${items.join('\n')}`;
    })
    .join('\n');
}

function rank(list: string[], id: string): number {
  const i = list.indexOf(id);
  return i === -1 ? 99 : i;
}

/** Everything the builder must know about the chosen preset, in prose. */
export function presetBrief(preset: StylePreset): string {
  return [
    `STYLE PRESET: ${preset.name} (${preset.id}) — ${preset.summary}`,
    `Mood: ${preset.mood.join(', ')}.`,
    `Fonts: display "${preset.fonts.display.family}", body "${preset.fonts.body.family}"${preset.fonts.mono ? `, mono "${preset.fonts.mono.family}"` : ''}.`,
    `Motion: ${preset.motion.character}`,
    `Imagery: ${preset.imagery.photoDirection} Treatment: ${preset.imagery.treatment}`,
    'Signature moves (use at least three):',
    ...preset.signatures.map((s) => `  - ${s}`),
    'Do:',
    ...preset.rules.do.map((s) => `  - ${s}`),
    "Don't:",
    ...preset.rules.dont.map((s) => `  - ${s}`),
  ].join('\n');
}

/** Known variant ids, de-duplicated, in first-use order. */
export function knownVariantIds(sectionIds: string[]): string[] {
  return [...new Set(sectionIds)].filter((id) => SECTION_CATALOG.some((s) => s.id === id));
}

/** The kit contract and the chosen sections' markup, for the builder's prompt. */
export function builderKitBrief(preset: StylePreset, sectionIds: string[]): string {
  const sources = knownVariantIds(sectionIds).map((id) => {
    const s = readSection(id);
    return `--- SECTION ${s.id} (${s.category}: ${s.name}) ---\n${s.markup}`;
  });
  return [
    'DESIGN KIT (hand-designed starting point — use it, do not reinvent it):',
    presetBrief(preset),
    '',
    'Kit files are ALREADY in the workspace; link them, never read or rewrite them. Do not list or inspect the workspace first: your first action is write_file for index.html.',
    `  In every page <head>: <link rel="stylesheet" href="/${KIT_SITE_FILES.presetCss}">, <link rel="stylesheet" href="/${KIT_SITE_FILES.baseCss}">, <link rel="stylesheet" href="/${KIT_SITE_FILES.sectionsCss}">, then your own small stylesheet. Before </body>: <script src="/${KIT_SITE_FILES.baseJs}" defer></script> and <script src="/${KIT_SITE_FILES.sectionsJs}" defer></script>.`,
    `  /${KIT_SITE_FILES.sectionsCss} already holds the finished CSS of every section below; do not copy or rewrite it.`,
    '  Load the preset fonts in <head> with the Google Fonts <link> shown in kit/preset.css\'s header comment.',
    `  Stand-in art (use when the business supplied no photos): /${KIT_SITE_FILES.artDir}/<kind>-<n>.svg with kind in ${ART_KINDS.join('|')} and n in ${ART_SEEDS.join('|')}. Replace every "kit-art:<kind>[:n]" placeholder in section markup with such a path or with a real supplied asset.`,
    'How to use the sections below:',
    '  - Copy each section\'s markup into the page, then rewrite ALL copy, links, list items and image alts for this business. Never leave sample text (Harbor & Pine is a placeholder brand).',
    '  - Keep the structure, class names and data-reveal hooks exactly, because the CSS depends on them; add or remove repeated items (cards, rows) as the content needs.',
    '  - Forms post to a placeholder action (/contact, /subscribe): point them at a real handler (e.g. a POST route in server.mjs) or a mailto: link. Never fake a success message for data that is not sent.',
    '  - Use only var(--k-*) tokens for colour, type, radius, spacing and motion; never hard-code new colours or fonts.',
    '  - Each section root gets data-section="<kebab-case DesignSpecification section name>" (alongside data-kit-section) and an id; every in-page link (nav, buttons) must point at one of those ids. Put data-component="<kebab-case name>" on the element that implements each componentSpecification (e.g. FAQAccordion -> data-component="faq-accordion").',
    '  - Never draw placeholder boxes or "placeholder" labels: use a supplied or stock photo, or a kit art file. For a map, use a photo or art file plus a "Get directions" link to Google Maps.',
    '  - Apply the preset signature moves above where they fit; that is what makes the site look designed.',
    '',
    `Preset tokens (already in /${KIT_SITE_FILES.presetCss}, shown for reference):`,
    presetToCss(preset),
    ...sources,
  ].join('\n');
}
