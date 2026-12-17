'use client';

import { useEffect, useRef, useState } from 'react';
import { isValidLink, type UploadedMaterialItem } from '../lib/questionnaire/questionnaire-state';

interface MaterialUploadPanelProps {
  files: UploadedMaterialItem[];
  links: string[];
  onChangeFiles: (files: UploadedMaterialItem[]) => void;
  onChangeLinks: (links: string[]) => void;
  /** Highlight the missing-photo requirement (after the owner tried to continue). */
  showRequired?: boolean;
}

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per file
const MAX_FILES = 30;
const ACCEPT = 'image/*,.pdf,.doc,.docx,.txt,.csv,.xlsx,.pptx,video/*';

function classifyFileCategory(mimeType: string, name: string): UploadedMaterialItem['category'] {
  if (mimeType.startsWith('image/') || /\.(jpe?g|png|webp|gif|svg|heic|avif)$/i.test(name)) return 'image';
  if (mimeType === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.includes('document') || mimeType.includes('text') || /\.(docx?|txt|csv|xlsx?|pptx?)$/i.test(name)) {
    return 'document';
  }
  return 'other';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LinkAdder({
  links,
  onChange,
  label,
  placeholder,
  id,
}: {
  links: string[];
  onChange: (links: string[]) => void;
  label: string;
  placeholder: string;
  id: string;
}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (!isValidLink(trimmed)) {
      setError('That doesn’t look like a web address. Try something like instagram.com/yourshop');
      return;
    }
    if (!links.includes(trimmed)) onChange([...links, trimmed]);
    setDraft('');
    setError(null);
  };

  return (
    <div>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          id={id}
          type="url"
          inputMode="url"
          className="field"
          value={draft}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          onBlur={() => draft.trim() && add()}
          placeholder={placeholder}
        />
        <button type="button" className="btn btn-ghost" onClick={add}>
          Add
        </button>
      </div>
      {error && (
        <p className="field-hint" role="alert" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      )}
      {links.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {links.map((link) => (
            <span key={link} className="chip">
              {link}
              <button type="button" aria-label={`Remove ${link}`} onClick={() => onChange(links.filter((l) => l !== link))}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function MaterialUploadPanel({
  files,
  links,
  onChangeFiles,
  onChangeLinks,
  showRequired = false,
}: MaterialUploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});

  const imageCount = files.filter((f) => f.category === 'image').length;

  // Create previews for retained File objects; revoke all on unmount
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const item of files) {
      if (item.category === 'image' && item.file && typeof URL.createObjectURL === 'function') {
        let url = objectUrlsRef.current.get(item.id);
        if (!url) {
          url = URL.createObjectURL(item.file);
          objectUrlsRef.current.set(item.id, url);
        }
        next[item.id] = url;
      }
    }
    setPreviewMap(next);
  }, [files]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const problems: string[] = [];
    const added: UploadedMaterialItem[] = [];
    const known = new Set(files.map((f) => `${f.name}:${f.sizeBytes}`));

    for (const file of Array.from(fileList)) {
      if (files.length + added.length >= MAX_FILES) {
        problems.push(`You can add up to ${MAX_FILES} files.`);
        break;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        problems.push(`"${file.name}" is larger than 25 MB.`);
        continue;
      }
      if (file.size === 0) {
        problems.push(`"${file.name}" is empty.`);
        continue;
      }
      if (known.has(`${file.name}:${file.size}`)) continue; // silently ignore duplicates
      known.add(`${file.name}:${file.size}`);
      added.push({
        id: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'application/octet-stream',
        category: classifyFileCategory(file.type, file.name),
        file,
      });
    }

    setUploadError(problems.length ? problems.join(' ') : null);
    if (added.length > 0) onChangeFiles([...files, ...added]);
    if (inputRef.current) inputRef.current.value = '';
  };

  const removeFile = (id: string) => {
    const url = objectUrlsRef.current.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      objectUrlsRef.current.delete(id);
    }
    onChangeFiles(files.filter((f) => f.id !== id));
  };

  const missing = imageCount === 0;

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload photos, logo or documents"
        className={`dropzone aakaar-focus-ring${dragging ? ' is-dragging' : ''}${showRequired && missing ? ' is-missing' : ''}`}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          aria-label="Upload business materials"
          accept={ACCEPT}
          onChange={(e) => addFiles(e.target.files)}
          style={{ display: 'none' }}
        />
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="var(--accent-olive)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginBottom: 10 }}>
          <path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
        </svg>
        <p style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 600 }}>
          Drop your photos and logo here, or <span style={{ textDecoration: 'underline' }}>browse</span>
        </p>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>
          JPG, PNG, WebP, SVG · menus & brochures as PDF · up to 25 MB each
        </p>
      </div>

      <div
        role="status"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontSize: 13.5,
          color: missing ? (showRequired ? 'var(--danger)' : 'var(--ink-secondary)') : 'var(--success)',
        }}
      >
        <span className={`badge ${missing ? 'badge-required' : 'badge-ok'}`}>
          {missing ? 'Required' : '✓ Done'}
        </span>
        {missing
          ? 'Add at least one photo of your business or your logo.'
          : `${imageCount} photo${imageCount === 1 ? '' : 's'} added${files.length > imageCount ? ` · ${files.length - imageCount} other file${files.length - imageCount === 1 ? '' : 's'}` : ''}.`}
      </div>

      {uploadError && (
        <div className="alert" role="alert">
          {uploadError}
        </div>
      )}

      {files.length > 0 && (
        <div className="thumb-grid">
          {files.map((item) => (
            <div key={item.id} className="thumb" title={`${item.name} · ${formatBytes(item.sizeBytes)}`}>
              {previewMap[item.id] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewMap[item.id]} alt={item.name} />
              ) : (
                <>
                  <span className="badge">{item.category}</span>
                  <span className="thumb-name">{item.name}</span>
                  <span className="thumb-name" style={{ color: 'var(--ink-muted)' }}>
                    {formatBytes(item.sizeBytes)}
                  </span>
                </>
              )}
              <button type="button" className="thumb-remove" aria-label={`Remove ${item.name}`} onClick={() => removeFile(item.id)}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <LinkAdder
        id="material-links"
        links={links}
        onChange={onChangeLinks}
        label="Instagram, Google Maps, or existing website (optional)"
        placeholder="instagram.com/yourbusiness"
      />
    </div>
  );
}
