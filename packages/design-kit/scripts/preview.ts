/**
 * Render kit sections in presets to HTML (and PNG screenshots) for review.
 *
 *   pnpm --filter @aakaar/design-kit preview -- --preset atelier-editorial --sections hero-editorial-split,footer-minimal-line
 *   pnpm --filter @aakaar/design-kit preview -- --all            # every preset with its recommended page
 *   pnpm --filter @aakaar/design-kit preview -- --sections hero-poster-grid --presets brutalist-grid,noir-luxe --shot
 *
 * Output goes to --out (default: ./.preview).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { StylePreset } from '../src/index.js';
// @ts-expect-error plain ESM helper without types
import { SOURCES_PATH, renderSources } from './bundle.mjs';

// Re-embed section files first so edits to sections/*.html show up without a build.
writeFileSync(SOURCES_PATH, renderSources());
const { STYLE_PRESETS, composePage, hasSectionFile, requirePreset } = await import('../src/index.js');

const { values } = parseArgs({
  options: {
    preset: { type: 'string' },
    presets: { type: 'string' },
    sections: { type: 'string' },
    all: { type: 'boolean', default: false },
    shot: { type: 'boolean', default: false },
    width: { type: 'string', default: '1440' },
    mobile: { type: 'boolean', default: false },
    out: { type: 'string', default: '.preview' },
  },
});

/** A full page from a preset's first-choice section in each category it recommends. */
function recommendedPage(preset: StylePreset): string[] {
  const order = ['nav', 'hero', 'proof', 'features', 'story', 'showcase', 'pricing', 'testimonial', 'team', 'process', 'faq', 'cta', 'contact', 'footer'] as const;
  return order
    .map((cat) => preset.sections[cat]?.find(hasSectionFile))
    .filter((id): id is string => Boolean(id));
}

async function main(): Promise<void> {
  const outDir = path.resolve(values.out ?? '.preview');
  mkdirSync(outDir, { recursive: true });
  const presetIds = values.all
    ? STYLE_PRESETS.map((p) => p.id)
    : (values.presets ?? values.preset ?? 'atelier-editorial').split(',');
  const explicit = values.sections?.split(',').filter(Boolean);

  const pages = presetIds.map((id) => {
    const preset = requirePreset(id.trim());
    const sectionIds = explicit ?? recommendedPage(preset);
    const file = path.join(outDir, `${preset.id}.html`);
    writeFileSync(file, composePage({ preset, sectionIds, title: `${preset.name} — kit preview` }));
    return { preset, file };
  });
  pages.forEach((p) => process.stdout.write(`${p.file}\n`));

  if (!values.shot) return;
  const { chromium } = await import('playwright');
  // KIT_CHROME lets the preview reuse any local Chrome when Playwright's own build is missing.
  const browser = await chromium.launch(process.env.KIT_CHROME ? { executablePath: process.env.KIT_CHROME } : {});
  try {
    const width = values.mobile ? 390 : Number(values.width);
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    for (const { preset, file } of pages) {
      await page.goto(`file://${file}`, { waitUntil: 'networkidle' });
      // Reveal everything so full-page shots show final state.
      await page.evaluate(() => {
        document.querySelectorAll('[data-reveal]').forEach((el) => el.classList.add('is-in'));
        document.querySelectorAll('img[loading="lazy"]').forEach((img) => img.setAttribute('loading', 'eager'));
      });
      await page.waitForTimeout(1200);
      const png = file.replace(/\.html$/, values.mobile ? '.mobile.png' : '.png');
      await page.screenshot({ path: png, fullPage: true });
      process.stdout.write(`${png}\n`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
