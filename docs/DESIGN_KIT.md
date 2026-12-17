# Design kit (`@aakaar/design-kit`)

Generated sites used to look generic because the Designer invented every style from a
text brief and the Builder wrote every section from a blank file. The kit gives both
agents a hand-designed starting point instead.

## What's in it

| Piece | Where | What it is |
| --- | --- | --- |
| 19 style presets | `src/presets/*.ts` | Font pair, palette, type scale, shape, spacing, motion, imagery direction, signature moves and do/don't rules, plus recommended sections per category. |
| 49 section variants | `sections/<category>/<id>.html` | Nav, hero, proof, features, story, showcase, pricing, testimonial, team, process, FAQ, CTA, contact and footer sections. Each one is styled only with `--k-*` tokens, so the same markup re-skins with any preset. |
| Base layer | `kit/base.css`, `kit/base.js` | Utilities (`.k-btn`, `.k-container`, …), type defaults, and dependency-free hooks for reveal, nav, menus and counters. |
| Stand-in art | `src/art.ts` | Abstract SVG artwork in eight styles, generated in the preset's palette. Used when the business has no photos. We own it, so there are no licences to track. |

## How a generation uses it

1. **Designer.** Its prompt lists the presets and section variants. It sets
   `stylePresetId`, starts `colorTokens` and `typography` from the preset, and gives every
   page section a `kitVariant`.
2. **Workflow.** Before the first build it writes these files into the sandbox:
   - `kit/preset.css`: the tokens, with the designer's colour overrides; unreadable ones are ignored.
   - `kit/base.css` and `kit/base.js`.
   - `kit/sections.css` and `kit/sections.js`: styles and scripts for the chosen variants only.
   - `assets/art/<kind>-<n>.svg`: stand-in art.
3. **Builder.** Its prompt gets the preset brief and the markup of the chosen variants.
   It copies the markup, rewrites all the copy, links the kit files and replaces
   `kit-art:` placeholders. It does not write section CSS.

Specs without `stylePresetId` (old generations, revisions) behave exactly as before.

## Stock photos

If the owner uploaded no images, the Designer writes 4-6 `photoQueries` and the workflow
looks up real photos before the first build (`src/photos.ts`). The Builder hotlinks them
and adds a "Photo credits" line in the footer. It uses stock photos for heroes, products
and places, but never presents them as the business's own staff or customers. The kit art
fills every other slot. A failed lookup never fails the build.

| Provider | Env var (runner) | Notes |
| --- | --- | --- |
| Pexels | `PEXELS_API_KEY` | Best quality; new key issuance was paused in Dec 2026. |
| Unsplash | `UNSPLASH_ACCESS_KEY` | **Set in production.** The demo tier allows 50 searches/hour (about 8 sites/hour); apply for production access to raise it. |
| Openverse | none | Openly licensed (CC0/CC BY) photos; small anonymous rate limit, so it's only a fallback. |

The photos found for a site are saved to `kit/photos.json` in its workspace.

## Working on the kit

```bash
cd packages/design-kit
# Render pages for review. Add --shot for PNGs and --mobile for 390px.
# KIT_CHROME points at any local Chrome if Playwright's own browser is missing.
npx tsx scripts/preview.ts --all --shot --out .preview
npx tsx scripts/preview.ts --presets noir-luxe,playful-pop --sections hero-poster-grid --shot

node scripts/bundle.mjs   # after editing sections/ or kit/: re-embeds them into src/generated/sources.ts
```

The kit's code reads sections from `src/generated/sources.ts`, not the disk, so it
still works when bundled into the runner function. A unit test fails if that file is
out of date. The section format and token contract are in `sections/README.md`.

### Before/after harness

`scripts/ab-test.ts` runs the same businesses through the Designer and Builder prompts
twice: once without the kit (the prompts as they were) and once with it, on the same
model. It then screenshots both versions at 1440px and 390px.

```bash
OPENROUTER_API_KEY=... npx tsx scripts/ab-test.ts --out .ab-test [--model id] [--only bakery]
```

### First result (2026-12-18, `deepseek/deepseek-v4.1-flash-1214`, home page only)

Left: the current pipeline. Right: the same business and model with the kit.

![Bakery before and after](design-kit/before-after-bakery.jpg)
![Physiotherapy clinic before and after](design-kit/before-after-physio.jpg)

| Business | Builder output tokens (before → after) | Page length (before → after) |
| --- | --- | --- |
| Bakery | 23.7k → 13.2k | 3.5k px → 8.1k px |
| Physio clinic | 25.5k → 8.9k | 3.9k px → 8.5k px |

The Builder writes less because the section CSS is seeded rather than generated.
