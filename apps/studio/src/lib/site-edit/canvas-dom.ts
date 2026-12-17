import { EDIT_INJECTED_ATTR, assembleSavedHtml } from './html-source';

/** Elements that can be edited as text. Only ones with visible text are marked. */
export const EDITABLE_SELECTOR =
  'h1,h2,h3,h4,h5,h6,p,a,li,span,button,blockquote,figcaption,label,td,th,small,strong,em';

const EDIT_ATTR = 'data-aakaar-editable';
const INDEX_ATTR = 'data-aakaar-idx';
/** Enter inserts a line break here (Shift+Enter); elsewhere Enter saves the text. */
const MULTILINE_TAGS = new Set(['P', 'BLOCKQUOTE', 'FIGCAPTION']);

export interface TextTarget {
  index: number;
  tag: string;
  text: string;
}

export interface EditController {
  /** Saves the text currently being edited, if any. */
  commit(): void;
  startEdit(index: number): void;
  changeCount(): number;
}

/** What the parent React tree may call on the mounted canvas. */
export interface CanvasHandle {
  /** The page as a source file: edited DOM with editor markers and inline colour overrides removed. */
  serialize(colourNames: readonly string[], originalSource: string): string;
  startEdit(index: number): void;
}

/** Marks every text element in the iframe document; returns the list and each element's original HTML. */
export function markEditables(doc: Document): { targets: TextTarget[]; baseline: Map<number, string> } {
  const targets: TextTarget[] = [];
  const baseline = new Map<number, string>();
  doc.querySelectorAll<HTMLElement>(EDITABLE_SELECTOR).forEach((el) => {
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const index = targets.length;
    el.setAttribute(EDIT_ATTR, '');
    el.setAttribute(INDEX_ATTR, String(index));
    baseline.set(index, el.innerHTML);
    targets.push({ index, tag: el.tagName.toLowerCase(), text });
  });
  return { targets, baseline };
}

/** Click-to-edit, Enter/Esc, plain-text paste, and no link navigation or form submits. */
export function attachEditing(
  doc: Document,
  baseline: ReadonlyMap<number, string>,
  onChange: (changed: number) => void,
): EditController {
  const changed = new Set<number>();
  let active: HTMLElement | null = null;
  const indexOf = (el: HTMLElement) => Number(el.getAttribute(INDEX_ATTR));

  const commit = () => {
    if (!active) return;
    const el = active;
    active = null;
    el.removeAttribute('contenteditable');
    const index = indexOf(el);
    if (el.innerHTML === baseline.get(index)) changed.delete(index);
    else changed.add(index);
    onChange(changed.size);
  };

  const cancel = () => {
    if (!active) return;
    const el = active;
    active = null;
    el.innerHTML = baseline.get(indexOf(el)) ?? el.innerHTML;
    el.removeAttribute('contenteditable');
    onChange(changed.size);
  };

  const start = (el: HTMLElement) => {
    if (active === el) return;
    commit();
    active = el;
    el.setAttribute('contenteditable', 'true');
    el.focus();
    const range = doc.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const selection = doc.defaultView?.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  doc.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (target.closest('a, form')) event.preventDefault();
      const el = target.closest<HTMLElement>(`[${EDIT_ATTR}]`);
      if (el) start(el);
    },
    true,
  );
  doc.addEventListener('submit', (event) => event.preventDefault(), true);
  doc.addEventListener(
    'keydown',
    (event) => {
      if (!active) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
      } else if (event.key === 'Enter' && !(event.shiftKey && MULTILINE_TAGS.has(active.tagName))) {
        event.preventDefault();
        commit();
      }
    },
    true,
  );
  doc.addEventListener(
    'blur',
    (event) => {
      if (event.target === active) commit();
    },
    true,
  );
  doc.addEventListener(
    'paste',
    (event) => {
      if (!active) return;
      event.preventDefault();
      doc.execCommand('insertText', false, event.clipboardData?.getData('text/plain') ?? '');
    },
    true,
  );

  return {
    commit,
    startEdit(index) {
      const el = doc.querySelector<HTMLElement>(`[${INDEX_ATTR}="${index}"]`);
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      start(el);
    },
    changeCount: () => changed.size,
  };
}

/** Serializes the live page without any editor artefacts (works on a clone, so editing can continue). */
export function serializeEditedPage(
  doc: Document,
  controller: EditController,
  colourNames: readonly string[],
  originalSource: string,
  baseHref: string,
): string {
  controller.commit();
  const clone = doc.documentElement.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(`[${EDIT_INJECTED_ATTR}]`).forEach((node) => node.remove());
  clone.querySelectorAll(`[${EDIT_ATTR}], [${INDEX_ATTR}], [contenteditable]`).forEach((el) => {
    el.removeAttribute(EDIT_ATTR);
    el.removeAttribute(INDEX_ATTR);
    el.removeAttribute('contenteditable');
  });
  for (const name of colourNames) clone.style.removeProperty(name);
  if (clone.getAttribute('style') === '') clone.removeAttribute('style');
  return assembleSavedHtml(originalSource, clone.outerHTML, baseHref);
}
