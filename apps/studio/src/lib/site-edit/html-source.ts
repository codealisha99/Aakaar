/**
 * Pure HTML helpers for the visual editor. The API's preview route rewrites root-relative `href="/…"` and
 * `src="/…"` to the preview base; the editor does the same for its srcdoc and reverses it on save.
 */

/** Attribute that marks every element the editor injects, so save can drop them. */
export const EDIT_INJECTED_ATTR = 'data-aakaar-injected';

export const EDIT_STYLE = `
[data-reveal] { opacity: 1 !important; transform: none !important; transition: none !important; }
[data-aakaar-editable] { cursor: text; }
[data-aakaar-editable]:hover { outline: 2px dashed #5b6b3a; outline-offset: 3px; }
[contenteditable="true"] { outline: 2px solid #5b6b3a !important; outline-offset: 3px; cursor: text; }
`;

export function previewBaseHref(apiUrl: string, generationId: string): string {
  return `${apiUrl}/generations/${encodeURIComponent(generationId)}/preview/`;
}

/** Keeps the original `<!DOCTYPE …>` (or '' when the page has none) so save can restore it. */
export function doctypeOf(html: string): string {
  const match = /^\s*(<!doctype[^>]*>)/i.exec(html);
  return match ? match[1]! : '';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Root-relative attributes become relative to the preview base, mirroring the API's preview route.
 * ponytail: url(/…) inside CSS is not rewritten, so CSS background images may not show in the editor; add when it matters.
 */
export function rootRelativeToBase(html: string, baseHref: string): string {
  return html.replace(/(href|src)=["']\/(?!\/)([^"']*)["']/gi, `$1="${baseHref}$2"`);
}

/** Reverses rootRelativeToBase: `href="<base>kit/x.css"` → `href="/kit/x.css"`. */
export function baseToRootRelative(html: string, baseHref: string): string {
  return html.replace(new RegExp(`(href|src)="${escapeRegExp(baseHref)}`, 'gi'), '$1="/');
}

/** The srcdoc document: preview base for assets, editor styles, and no scripts (the sandbox blocks them anyway). */
export function buildEditSrcDoc(source: string, baseHref: string): string {
  const rewritten = rootRelativeToBase(source, baseHref);
  const injected = `<base href="${baseHref}" ${EDIT_INJECTED_ATTR}=""><style ${EDIT_INJECTED_ATTR}="">${EDIT_STYLE}</style>`;
  if (/<head[\s>]/i.test(rewritten)) {
    return rewritten.replace(/<head([^>]*)>/i, (tag) => `${tag}${injected}`);
  }
  return `${injected}${rewritten}`;
}

/** Final file text: original doctype, serialized DOM (already stripped by the caller), relative root links. */
export function assembleSavedHtml(originalSource: string, strippedDom: string, baseHref: string): string {
  const doctype = doctypeOf(originalSource);
  const body = baseToRootRelative(strippedDom, baseHref);
  return doctype ? `${doctype}\n${body}\n` : `${body}\n`;
}
