import { describe, expect, it } from 'vitest';
import {
  ART_KINDS,
  SECTION_CATALOG,
  STYLE_PRESETS,
  accentTextColor,
  applySpecColors,
  builderKitBrief,
  composePage,
  contrastRatio,
  fluid,
  generateArt,
  googleFontsUrl,
  kitSiteFiles,
  presetToCss,
  readSection,
  requirePreset,
} from '@aakaar/design-kit';
import { builderKitContext } from '../../packages/agents/src/builder/index.js';
import { ToolRegistry, isSeededKitFile, registerFilesystemTools } from '@aakaar/tools';
import type { DesignSpecification } from '@aakaar/shared';
import { readFileSync } from 'node:fs';
// @ts-expect-error plain ESM helper without types
import { SOURCES_PATH, renderSources } from '../../packages/design-kit/scripts/bundle.mjs';

const catalogIds = new Set(SECTION_CATALOG.map((s) => s.id));

describe('style presets', () => {
  it('ships 15-20 presets with unique ids', () => {
    expect(STYLE_PRESETS.length).toBeGreaterThanOrEqual(15);
    expect(STYLE_PRESETS.length).toBeLessThanOrEqual(20);
    expect(new Set(STYLE_PRESETS.map((p) => p.id)).size).toBe(STYLE_PRESETS.length);
  });

  it.each(STYLE_PRESETS.map((p) => [p.id, p] as const))('%s meets WCAG AA for text', (_id, preset) => {
    const c = preset.colors;
    expect(contrastRatio(c.ink, c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.inkMuted, c.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.onAccent, c.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(accentTextColor(c), c.bg)).toBeGreaterThanOrEqual(3);
  });

  it.each(STYLE_PRESETS.map((p) => [p.id, p] as const))('%s keeps card radii card-shaped', (_id, preset) => {
    // radiusLg rounds cards, panels and media; pill values turn them into ovals that clip text.
    expect(parseFloat(preset.shape.radiusLg)).toBeLessThanOrEqual(40);
    expect(parseFloat(preset.shape.radius)).toBeLessThanOrEqual(24);
  });

  it.each(STYLE_PRESETS.map((p) => [p.id, p] as const))('%s only recommends real sections', (_id, preset) => {
    const recommended = Object.values(preset.sections).flat();
    expect(recommended.length).toBeGreaterThan(10);
    expect(recommended.filter((id) => !catalogIds.has(id))).toEqual([]);
  });

  it('renders every token as a CSS custom property', () => {
    const css = presetToCss(requirePreset('atelier-editorial'));
    for (const name of ['--k-bg', '--k-accent-text', '--k-font-display', '--k-step-6', '--k-btn-shadow', '--k-dur']) {
      expect(css).toContain(`${name}:`);
    }
    expect(css).toContain("'Instrument Serif'");
  });

  it('builds one Google Fonts URL with italics and merged weights', () => {
    const url = googleFontsUrl(requirePreset('swiss-precision'));
    expect(url.match(/family=/g)).toHaveLength(1);
    expect(url).toContain('Schibsted+Grotesk:wght@400;500;700;800');
    expect(googleFontsUrl(requirePreset('noir-luxe'))).toContain('Cormorant+Garamond:ital,wght@0,400;0,500;1,400;1,500');
  });

  it('produces fluid sizes that clamp between min and max', () => {
    expect(fluid(1, 1)).toBe('1rem');
    expect(fluid(2, 4)).toMatch(/^clamp\(2rem, .+vw, 4rem\)$/);
  });
});

describe('brand colour overrides', () => {
  const preset = requirePreset('hearth-local');

  it('applies brand primary and recomputes the readable on-colour', () => {
    const next = applySpecColors(preset, { primary: '#FFE14D' });
    expect(next.colors.primary).toBe('#FFE14D');
    expect(contrastRatio(next.colors.onPrimary, '#FFE14D')).toBeGreaterThanOrEqual(4.5);
    expect(preset.colors.primary).toBe('#7A3B18');
  });

  it('ignores text colours that would be unreadable', () => {
    const next = applySpecColors(preset, { background: '#FFFFFF', textPrimary: '#EEEEEE' });
    expect(next.colors.ink).toBe(preset.colors.ink);
    expect(next.colors.bg).toBe(preset.colors.bg);
  });
});

describe('stand-in art', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const preset = requirePreset('playful-pop');
    expect(generateArt(preset, { kind: 'portrait', seed: '1' })).toBe(generateArt(preset, { kind: 'portrait', seed: '1' }));
    expect(generateArt(preset, { kind: 'portrait', seed: '1' })).not.toBe(generateArt(preset, { kind: 'portrait', seed: '2' }));
  });

  it.each(STYLE_PRESETS.map((p) => [p.id, p] as const))('%s renders valid SVG of every kind', (_id, preset) => {
    for (const kind of ART_KINDS) {
      const svg = generateArt(preset, { kind });
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('undefined');
    }
  });
});

describe('section variants', () => {
  it('embedded sources match the section files (run node scripts/bundle.mjs)', () => {
    expect(readFileSync(SOURCES_PATH, 'utf8')).toBe(renderSources());
  });

  it.each(SECTION_CATALOG.map((s) => [s.id] as const))('%s follows the section contract', (id) => {
    const section = readSection(id);
    expect(section.markup).toContain(`data-kit-section="${id}"`);
    expect(section.markup).toMatch(new RegExp(`class="${id}[ "]`));
    // Only preset tokens may set colour and type.
    expect(section.css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(section.css).not.toMatch(/\b(rgba?|hsla?|oklch)\((?!\s*from\b)/i); // relative colours from tokens are fine
    expect(section.css).not.toMatch(/font-family:(?!\s*var\()/i);
    const h1s = (section.markup.match(/<h1[\s>]/g) ?? []).length;
    expect(h1s).toBe(section.category === 'hero' ? 1 : 0);
    // Every image has alt text.
    for (const img of section.markup.match(/<img\b[^>]*>/g) ?? []) expect(img).toMatch(/\balt="/);
  });

  it('composes a full page with no unresolved art placeholders', () => {
    const preset = requirePreset('tech-midnight');
    const html = composePage({ preset, sectionIds: ['nav-classic-bar', 'hero-editorial-split', 'footer-minimal-line'] });
    expect(html).toContain('<main id="main">');
    expect(html).toContain('--k-primary: #D4FF3F');
    expect(html).not.toMatch(/kit-art:/);
    expect(html.indexOf('nav-classic-bar')).toBeLessThan(html.indexOf('<main'));
  });
});

describe('builder handoff', () => {
  const spec = {
    designDirection: 'x',
    brandInterpretation: 'x',
    stylePresetId: 'atelier-editorial',
    colorTokens: { primary: '#111111', secondary: '#222222', accent: '#B4532A', background: '#F4EFE6', surface: '#FFFFFF', textPrimary: '#1C1915', textSecondary: '#5E564B' },
    typography: { headingFont: 'Instrument Serif', bodyFont: 'Instrument Sans', scale: {} },
    spacingSystem: { unit: '8px', sectionPadding: '96px', containerMaxWidth: '1240px' },
    pageStructure: [
      { route: '/', title: 'Home', sections: [
        { name: 'Hero', purpose: 'p', contentSummary: 'c', kitVariant: 'hero-editorial-split' },
        { name: 'Footer', purpose: 'p', contentSummary: 'c', kitVariant: 'footer-minimal-line' },
      ] },
    ],
    componentSpecifications: [],
    responsiveRules: [],
    interactionRequirements: [],
    accessibilityRequirements: [],
  } as unknown as DesignSpecification;

  it('gives the first build the preset brief and the chosen section sources', () => {
    const brief = builderKitContext({ designSpec: spec });
    expect(brief).toContain('Atelier Editorial');
    expect(brief).toContain('--- SECTION hero-editorial-split');
    expect(brief).toContain('--- SECTION footer-minimal-line');
    expect(brief).not.toContain('<style>');
    expect(brief).not.toContain('--- SECTION nav-classic-bar');
  });

  it('keeps repairs short and skips specs without a preset', () => {
    expect(builderKitContext({ designSpec: spec, repairInstructions: 'fix nav' })).not.toContain('--- SECTION');
    expect(builderKitContext({ designSpec: { ...spec, stylePresetId: undefined } })).toBe('');
  });

  it('ignores unknown variant ids instead of failing', () => {
    expect(() => builderKitBrief(requirePreset('noir-luxe'), ['does-not-exist'])).not.toThrow();
  });

  it('answers builder reads of seeded kit files with a pointer, not the file', async () => {
    expect(isSeededKitFile('kit/sections.css')).toBe(true);
    expect(isSeededKitFile('./assets/art/wide-1.svg')).toBe(true);
    expect(isSeededKitFile('index.html')).toBe(false);
    const registry = new ToolRegistry();
    registerFilesystemTools(registry);
    const tools = registry.toAISDKTools({ generationId: 'g', projectId: 'p', agentRole: 'builder', agentRunId: 'r' } as never);
    const result = (await tools.read_file!.execute!({ path: 'kit/sections.css' }, { toolCallId: 't', messages: [] } as never)) as { content: string };
    expect(result.content).toMatch(/do not read/);
  });

  it('seeds preset css, base files and art into the site', () => {
    const files = kitSiteFiles(requirePreset('zen-minimal'), {
      sectionIds: ['hero-editorial-split', 'showcase-project-list', 'hero-editorial-split', 'nope'],
      extraVariables: { '--k-secondary': '#123456' },
    });
    expect(Object.keys(files)).toEqual(expect.arrayContaining(['kit/preset.css', 'kit/base.css', 'kit/base.js', 'kit/sections.css', 'kit/sections.js', 'assets/art/portrait-1.svg']));
    expect(files['kit/sections.css']!.match(/\/\* hero-editorial-split \*\//g)).toHaveLength(1);
    expect(files['kit/sections.css']).toContain('.showcase-project-list');
    expect(files['kit/preset.css']).toContain('--k-secondary: #123456');
    expect(files['kit/preset.css']).toContain('fonts.googleapis.com');
  });
});
