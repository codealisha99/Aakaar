'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  API_URL,
  artifactUrlFor,
  saveManualEdit,
  type ManualEditFile,
} from '../../lib/site-api';
import { authHeaders } from '../../lib/account';
import { buildEditSrcDoc, previewBaseHref } from '../../lib/site-edit/html-source';
import {
  colourLabel,
  parseColourVariables,
  rewriteColourVariables,
} from '../../lib/site-edit/colours';
import { summarizeChanges } from '../../lib/site-edit/summary';
import type { CanvasHandle, TextTarget } from '../../lib/site-edit/canvas-dom';

/** Keep in step with the API's MAX_EDIT_FILES. */
const MAX_FILES = 20;
const EDITABLE_EXTENSIONS = ['.html', '.htm', '.css'];

export interface ColourField {
  name: string;
  label: string;
  original: string;
  value: string;
}

export interface EditSession {
  ready: boolean;
  loadError: string | null;
  pages: string[];
  selectedPage: string;
  srcDoc: string;
  baseHref: string;
  /** Bumped on discard so the canvas remounts from the original source. */
  nonce: number;
  colours: ColourField[];
  textTargets: TextTarget[];
  textChanges: number;
  dirty: boolean;
  saving: boolean;
  saveError: string | null;
  canvasRef: MutableRefObject<CanvasHandle | null>;
  selectPage(path: string): void;
  setColour(name: string, hex: string): void;
  discard(): void;
  /** False when the user keeps unsaved changes; otherwise true (after discarding them). */
  requestLeave(): boolean;
  save(): Promise<void>;
  onTextChanges(count: number): void;
  onTextTargets(targets: TextTarget[]): void;
}

async function loadSources(generationId: string, paths: readonly string[]): Promise<Record<string, string>> {
  const entries = await Promise.all(
    paths.map(async (path) => {
      const res = await fetch(artifactUrlFor(generationId, path), { cache: 'no-store', headers: authHeaders() });
      if (!res.ok) throw new Error(`Could not load ${path} (HTTP ${res.status}).`);
      return [path, await res.text()] as const;
    }),
  );
  return Object.fromEntries(entries);
}

function pageSort(a: string, b: string): number {
  const rank = (p: string) => (p === 'workspace/index.html' ? 0 : 1);
  return rank(a) - rank(b) || a.localeCompare(b);
}

/** Loads the site's HTML and CSS once the editor opens, and owns colour edits and saving. */
export function useEditSession(
  generationId: string,
  artifactPaths: readonly string[],
  enabled: boolean,
): EditSession {
  const [sources, setSources] = useState<Record<string, string> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [textChanges, setTextChanges] = useState(0);
  const [textTargets, setTextTargets] = useState<TextTarget[]>([]);
  const [nonce, setNonce] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const canvasRef = useRef<CanvasHandle | null>(null);
  const leaving = useRef(false);

  const editablePaths = useMemo(
    () =>
      artifactPaths.filter(
        (p) => p.startsWith('workspace/') && EDITABLE_EXTENSIONS.some((ext) => p.endsWith(ext)),
      ),
    [artifactPaths],
  );
  const pathsKey = editablePaths.join('|');

  useEffect(() => {
    if (!enabled || sources || loadError) return;
    let cancelled = false;
    loadSources(generationId, editablePaths)
      .then((loaded) => {
        if (!cancelled) setSources(loaded);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Could not open the editor.');
      });
    return () => {
      cancelled = true;
    };
    // editablePaths is keyed by pathsKey; the array identity changes on every inspection poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, sources, loadError, generationId, pathsKey]);

  const files = useMemo(() => sources ?? {}, [sources]);
  const pages = useMemo(
    () => Object.keys(files).filter((p) => /\.html?$/.test(p)).sort(pageSort),
    [files],
  );
  const selectedPage = pages.includes(selected) ? selected : (pages[0] ?? '');
  const baseHref = previewBaseHref(API_URL, generationId);
  const srcDoc = useMemo(
    () => (selectedPage ? buildEditSrcDoc(files[selectedPage] ?? '', baseHref) : ''),
    [files, selectedPage, baseHref],
  );

  const colours: ColourField[] = useMemo(
    () =>
      parseColourVariables(Object.values(files)).map((v) => ({
        name: v.name,
        label: colourLabel(v.name),
        original: v.hex,
        value: edits[v.name] ?? v.hex,
      })),
    [files, edits],
  );
  const colourChanges = colours.filter((c) => c.value !== c.original);
  const dirty = textChanges > 0 || colourChanges.length > 0;

  const discard = useCallback(() => {
    setEdits({});
    setTextChanges(0);
    setSaveError(null);
    setNonce((n) => n + 1);
  }, []);

  const requestLeave = useCallback(() => {
    if (!dirty) return true;
    if (!window.confirm('Discard your unsaved changes?')) return false;
    discard();
    return true;
  }, [dirty, discard]);

  const selectPage = useCallback(
    (path: string) => {
      if (path === selectedPage) return;
      if (!requestLeave()) return;
      setSelected(path);
    },
    [selectedPage, requestLeave],
  );

  const setColour = useCallback((name: string, hex: string) => {
    setEdits((prev) => ({ ...prev, [name]: hex }));
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!selectedPage) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updates = Object.fromEntries(colourChanges.map((c) => [c.name, c.value]));
      const colourNames = colours.map((c) => c.name);
      const pageSource =
        textChanges > 0 && canvasRef.current
          ? canvasRef.current.serialize(colourNames, files[selectedPage] ?? '')
          : (files[selectedPage] ?? '');
      const changed: ManualEditFile[] = [];
      for (const [path, original] of Object.entries(files)) {
        const base = path === selectedPage ? pageSource : original;
        const content = colourChanges.length > 0 ? rewriteColourVariables(base, updates) : base;
        if (content !== original) changed.push({ path, content });
      }
      if (changed.length === 0) throw new Error('There is nothing to save yet.');
      if (changed.length > MAX_FILES) {
        throw new Error('This change touches too many files to save at once.');
      }
      const summary = summarizeChanges({ texts: textChanges, colours: colourChanges.length });
      const accepted = await saveManualEdit(generationId, changed, summary);
      leaving.current = true;
      window.location.assign(`/sites/${accepted.generationId}`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save this version.');
    } finally {
      setSaving(false);
    }
  }, [selectedPage, colourChanges, colours, textChanges, files, generationId]);

  return {
    ready: Boolean(sources) && pages.length > 0,
    loadError,
    pages,
    selectedPage,
    srcDoc,
    baseHref,
    nonce,
    colours,
    textTargets,
    textChanges,
    dirty,
    saving,
    saveError,
    canvasRef,
    selectPage,
    setColour,
    discard,
    requestLeave,
    save,
    onTextChanges: setTextChanges,
    onTextTargets: setTextTargets,
  };
}
