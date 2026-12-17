import { describe, expect, it } from 'vitest';
import {
  colourLabel,
  normaliseHexInput,
  parseColourVariables,
  rewriteColourVariables,
  toHex,
} from '../../apps/studio/src/lib/site-edit/colours';
import {
  assembleSavedHtml,
  baseToRootRelative,
  buildEditSrcDoc,
  doctypeOf,
  rootRelativeToBase,
} from '../../apps/studio/src/lib/site-edit/html-source';
import { summarizeChanges } from '../../apps/studio/src/lib/site-edit/summary';

const BASE = 'https://api.example.test/generations/gen_1/preview/';

describe('colour parsing', () => {
  it('normalises hex, rgb and hsl to lowercase #rrggbb and skips non-colours', () => {
    expect(toHex('#7C3F1D')).toBe('#7c3f1d');
    expect(toHex('#abc')).toBe('#aabbcc');
    expect(toHex('rgb(255, 0, 128)')).toBe('#ff0080');
    expect(toHex('hsl(0, 100%, 50%)')).toBe('#ff0000');
    expect(toHex('hsl(120 100% 25%)')).toBe('#008000');
    expect(toHex('#11223344')).toBeNull();
    expect(toHex('rgba(0,0,0,0.5)')).toBeNull();
    expect(toHex('color-mix(in srgb, red, blue)')).toBeNull();
    expect(toHex('var(--x)')).toBeNull();
  });

  it('reads custom properties from :root and html blocks only, last declaration wins', () => {
    const css = `
      :root { --k-primary: #111111; --k-ink: rgb(0, 0, 0); --k-line: color-mix(in srgb, red, blue); --k-size: 4px; }
      .html { --k-accent: #ff0000; }
      html { --k-primary: #222222; }
      .card { --k-surface: #ffffff; }
    `;
    expect(parseColourVariables([css])).toEqual([
      { name: '--k-primary', hex: '#222222' },
      { name: '--k-ink', hex: '#000000' },
    ]);
  });

  it('drops a name whose winning declaration is no longer a plain colour', () => {
    const preset = ':root { --k-accent: #ff0000; }';
    const override = ':root { --k-accent: var(--k-primary); }';
    expect(parseColourVariables([preset, override])).toEqual([]);
  });

  it('accepts #abc and #aabbcc from a text box and rejects everything else', () => {
    expect(normaliseHexInput('abc')).toBe('#aabbcc');
    expect(normaliseHexInput(' #A1B2C3 ')).toBe('#a1b2c3');
    expect(normaliseHexInput('#12345')).toBeNull();
    expect(normaliseHexInput('red')).toBeNull();
  });

  it('labels known kit tokens and falls back to a readable name', () => {
    expect(colourLabel('--k-primary')).toBe('Brand colour');
    expect(colourLabel('--k-custom-thing')).toBe('Custom thing');
  });
});

describe('colour rewriting', () => {
  it('changes only the matching declarations inside :root and html blocks', () => {
    const css = `:root {\n  --k-primary: #111111;\n  --k-size: 4px;\n}\n.card { --k-primary: #333333; background: var(--k-primary); }\n`;
    const out = rewriteColourVariables(css, { '--k-primary': '#abcdef' });
    expect(out).toBe(`:root {\n  --k-primary: #abcdef;\n  --k-size: 4px;\n}\n.card { --k-primary: #333333; background: var(--k-primary); }\n`);
  });

  it('leaves a source without matching declarations byte-identical', () => {
    const html = '<style>:root{--k-ink:#000}</style><p style="--k-ink: #fff">x</p>';
    expect(rewriteColourVariables(html, { '--k-primary': '#abcdef' })).toBe(html);
  });
});

describe('HTML source helpers', () => {
  it('rewrites root-relative asset links to the preview base and reverses it exactly', () => {
    const source = `<link href="/kit/preset.css"><img src='/assets/a.png'><a href="/menu">m</a><a href="//cdn.example/x">x</a><a href="kit/base.css">k</a>`;
    const rewritten = rootRelativeToBase(source, BASE);
    expect(rewritten).toContain(`href="${BASE}kit/preset.css"`);
    expect(rewritten).toContain(`src="${BASE}assets/a.png"`);
    expect(rewritten).toContain('href="//cdn.example/x"');
    expect(rewritten).toContain('href="kit/base.css"');
    expect(baseToRootRelative(rewritten, BASE)).toBe(
      `<link href="/kit/preset.css"><img src="/assets/a.png"><a href="/menu">m</a><a href="//cdn.example/x">x</a><a href="kit/base.css">k</a>`,
    );
  });

  it('builds the srcdoc with a base tag and edit styles inside head, and no scripts', () => {
    const doc = buildEditSrcDoc('<!doctype html><html><head><title>T</title></head><body><h1>Hi</h1></body></html>', BASE);
    expect(doc).toMatch(new RegExp(`<head><base href="${BASE}" data-aakaar-injected=""><style data-aakaar-injected="">`));
    expect(doc).toContain('[data-reveal] { opacity: 1 !important');
    expect(doc).not.toMatch(/<script/i);
  });

  it('prepends the injected pieces when the page has no head', () => {
    expect(buildEditSrcDoc('<p>x</p>', BASE).startsWith('<base ')).toBe(true);
  });

  it('keeps the original doctype and drops nothing else when assembling the saved file', () => {
    const original = '<!DOCTYPE html>\n<html><head></head><body></body></html>';
    expect(doctypeOf(original)).toBe('<!DOCTYPE html>');
    expect(doctypeOf('<html></html>')).toBe('');
    const saved = assembleSavedHtml(original, `<html><head></head><body><a href="${BASE}menu">m</a></body></html>`, BASE);
    expect(saved).toBe('<!DOCTYPE html>\n<html><head></head><body><a href="/menu">m</a></body></html>\n');
  });
});

describe('change summary', () => {
  it('describes texts and colours with correct plurals, or nothing', () => {
    expect(summarizeChanges({ texts: 3, colours: 2 })).toBe('Edited 3 texts and 2 colours');
    expect(summarizeChanges({ texts: 1, colours: 0 })).toBe('Edited 1 text');
    expect(summarizeChanges({ texts: 0, colours: 1 })).toBe('Edited 1 colour');
    expect(summarizeChanges({ texts: 0, colours: 0 })).toBe('');
  });
});
