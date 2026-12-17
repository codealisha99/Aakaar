# Section variants

Hand-designed page sections that the builder agent copies and adapts. One file per
variant at `sections/<category>/<id>.html`; ids and briefs live in `src/catalog.ts`.

The same markup must look intentional in **every** preset (light and dark, serif and
grotesk, 0px and pill radii, hairline and 3px borders). That works only because the
section uses preset tokens and nothing else.

## File format

```html
<section class="<id> k-section" data-kit-section="<id>" aria-labelledby="<id>-title">
  ...markup...
</section>

<style>
.<id> { ... }
.<id>__part { ... }
</style>

<!-- optional; prefer base.js hooks -->
<script> (() => { ... })(); </script>
```

- Root element: `<section>` (nav: `<header>`, footer: `<footer>`) with `class="<id>"` and
  `data-kit-section="<id>"`.
- Class names are BEM, prefixed with the id: `.features-bento-grid__tile`. No bare or
  global selectors except kit utilities (`.k-*`).
- Wrap content in `.k-container`. Use `.k-section` for vertical rhythm unless the design
  needs its own padding.

## Tokens (the only allowed source of colour, type, shape and motion)

| Purpose | Tokens |
| --- | --- |
| Colour | `--k-bg --k-surface --k-surface-2 --k-ink --k-ink-muted --k-line --k-primary --k-on-primary --k-accent --k-on-accent --k-accent-text --k-shade --k-on-shade --k-shade-primary --k-shade-on-primary` |
| Fonts | `--k-font-display --k-font-body --k-font-mono` |
| Display type | `--k-display-weight --k-display-tracking --k-display-leading --k-display-transform --k-display-style` |
| Sizes | `--k-step--1 … --k-step-6`, `--k-step-mega` (fluid). `clamp()` with vw is fine for one-off display sizes. |
| Shape | `--k-radius --k-radius-lg --k-btn-radius --k-border` (border width) `--k-shadow` |
| Space | `--k-section --k-container --k-gutter` |
| Motion | `--k-ease --k-dur` |

`--k-accent` is a FILL colour and is often pale (butter, mint, peach): never use it for text on `--k-bg`. For coloured text (emphasised headline words, numerals, links) use `--k-accent-text`, which is guaranteed ≥3:1 on the background. Text on an accent fill uses `--k-on-accent`. `--k-shade` is always the darker of ink/bg and `--k-on-shade` the lighter: use them for scrims over photos, overlay navs and bands that must be dark in every preset (`--k-shade-primary`/`--k-shade-on-primary` give a button colour that stands out on the shade).

`color-mix(in srgb, var(--k-ink) 10%, transparent)` is allowed for tints. Never write a
literal colour, font family or font weight. Headings already get the display styles
from base.css; anything else set in the display face must repeat
`font-family/weight/letter-spacing/text-transform` from the display tokens.

## Kit utilities (kit/base.css)

`.k-container .k-section .k-section--tight .k-surface .k-surface-2 .k-invert` (a primary-coloured band
with swapped ink) `.k-eyebrow .k-lede .k-muted .k-small .k-measure .k-mono .k-rule .k-link
.k-btn .k-btn--ghost .k-btn--accent .k-btn--light .k-media .k-ratio-* .k-card .k-field .k-label
.k-input .k-sr-only`.

## Behaviour hooks (kit/base.js)

`data-reveal` (`="fade"`/`="scale"`), `data-reveal-group` (staggers children),
`data-nav` (adds `.is-scrolled`), `data-nav-toggle` + `aria-controls`, `data-count-to`
(write the final number as text too). Inline `<script>` only when a hook can't do it;
wrap it in an IIFE and scope queries to the section.

## Images

`<img src="kit-art:<kind>[:<n>]" alt="…" width height loading="lazy">` where kind is
`landscape | portrait | square | wide | tall` and n picks a variant (1-3). The preview
and the workflow replace these with on-palette generated art or real photos. Always
write a real, specific alt text.

## Content

Realistic sample copy for a plausible small business (not lorem ipsum, not "Feature 1").
Use the fictional **Harbor & Pine** where a brand name is needed. Keep it short: the
builder rewrites every word.

## Quality bar

- Looks designed, not templated: deliberate scale contrast, real typographic hierarchy,
  asymmetry where it helps, generous whitespace.
- Works at 390px and 1440px with no horizontal overflow; touch targets ≥ 44px.
- Accessible: semantic elements, one `h1` only in heroes (`h2` elsewhere), labelled
  landmarks and forms, visible focus, `prefers-reduced-motion` respected.
- Under ~170 lines per file.

## Preview

```bash
KIT_CHROME="<path to Chrome>" npx tsx scripts/preview.ts \
  --presets atelier-editorial,tech-midnight,brutalist-grid,playful-pop \
  --sections nav-classic-bar,<your-section>,footer-minimal-line --shot --out <dir>
# add --mobile for a 390px shot
```

The preview re-embeds sections automatically. Anything else that reads sections
(agents, tests) uses `src/generated/sources.ts`: run `node scripts/bundle.mjs` (or the
package build) after editing a section, and commit the regenerated file.
