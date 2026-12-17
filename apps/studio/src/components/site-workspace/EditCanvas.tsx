'use client';

import { useEffect, useRef, type MutableRefObject } from 'react';
import {
  attachEditing,
  markEditables,
  serializeEditedPage,
  type CanvasHandle,
  type EditController,
  type TextTarget,
} from '../../lib/site-edit/canvas-dom';

interface Props {
  title: string;
  srcDoc: string;
  baseHref: string;
  colourEdits: Record<string, string>;
  canvasRef: MutableRefObject<CanvasHandle | null>;
  onTextChanges: (count: number) => void;
  onTextTargets: (targets: TextTarget[]) => void;
}

/**
 * Sandboxed iframe with `allow-same-origin` and no `allow-scripts`: the parent can edit the DOM, and
 * generated scripts never run. The srcdoc is only rebuilt by remounting (page change or discard).
 */
export function EditCanvas({
  title,
  srcDoc,
  baseHref,
  colourEdits,
  canvasRef,
  onTextChanges,
  onTextTargets,
}: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const controllerRef = useRef<EditController | null>(null);
  const colourRef = useRef(colourEdits);
  colourRef.current = colourEdits;

  const applyColours = (doc: Document | null | undefined, colours: Record<string, string>) => {
    if (!doc?.documentElement) return;
    for (const [name, hex] of Object.entries(colours)) {
      doc.documentElement.style.setProperty(name, hex);
    }
  };

  const handleLoad = () => {
    const doc = frameRef.current?.contentDocument;
    if (!doc) return;
    const { targets, baseline } = markEditables(doc);
    controllerRef.current = attachEditing(doc, baseline, onTextChanges);
    onTextTargets(targets);
    applyColours(doc, colourRef.current);
  };

  useEffect(() => {
    canvasRef.current = {
      serialize: (colourNames, originalSource) => {
        const doc = frameRef.current?.contentDocument;
        const controller = controllerRef.current;
        if (!doc || !controller) return originalSource;
        return serializeEditedPage(doc, controller, colourNames, originalSource, baseHref);
      },
      startEdit: (index) => controllerRef.current?.startEdit(index),
    };
    return () => {
      canvasRef.current = null;
    };
  }, [canvasRef, baseHref]);

  useEffect(() => {
    applyColours(frameRef.current?.contentDocument, colourEdits);
  }, [colourEdits]);

  return (
    <iframe
      ref={frameRef}
      title={title}
      srcDoc={srcDoc}
      sandbox="allow-same-origin"
      onLoad={handleLoad}
      style={{
        display: 'block',
        width: '100%',
        height: 'min(72vh, 760px)',
        minHeight: 420,
        border: '1px solid var(--border-hairline)',
        borderRadius: 'var(--radius-md, 12px)',
        backgroundColor: '#fff',
      }}
    />
  );
}
