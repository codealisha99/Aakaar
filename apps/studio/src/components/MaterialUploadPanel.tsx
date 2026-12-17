'use client';

import { useEffect, useRef, useState } from 'react';
import { storageKeyFromUrl, uploadFile } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import { isHeicFile, prepareImage } from '../lib/questionnaire/image-prep';
import { isValidLink, type UploadedMaterialItem, usableImages } from '../lib/questionnaire/questionnaire-state';
import { track } from '../lib/analytics';

interface MaterialUploadPanelProps {
  files: UploadedMaterialItem[];
  links: string[];
  onChangeFiles: (files: UploadedMaterialItem[]) => void;
  /** Applies an async upload result to one file without clobbering other changes. */
  onPatchFile: (fileId: string, patch: Partial<UploadedMaterialItem>) => void;
  onChangeLinks: (links: string[]) => void;
  /** Highlight the missing-photo requirement (after the owner tried to continue). */
  showRequired?: boolean;
}

const MAX_SOURCE_BYTES = 25 * 1024 * 1024; // before resizing
const MAX_FILES = 30;
const ACCEPT = 'image/*,.heic,.heif,.pdf';

function classify(file: File): UploadedMaterialItem['category'] | null {
  if (file.type.startsWith('image/') || isHeicFile(file) || /\.(jpe?g|png|webp|gif|svg|avif)$/i.test(file.name)) return 'image';
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf';
  return null;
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
  const { t } = useLocale();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (!isValidLink(trimmed)) {
      setError(t.links.invalid);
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
          {t.links.add}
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
              <button type="button" aria-label={t.links.remove(link)} onClick={() => onChange(links.filter((l) => l !== link))}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Object URLs for files held in memory; uploaded files restored from elsewhere use their server URL. */
function usePreviews(files: UploadedMaterialItem[]): Record<string, string> {
  const urls = useRef(new Map<string, { file: File; url: string }>());
  const [map, setMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    const live = new Set<string>();
    for (const item of files) {
      if (item.category !== 'image') continue;
      if (item.file) {
        const cached = urls.current.get(item.id);
        if (!cached || cached.file !== item.file) {
          if (cached) URL.revokeObjectURL(cached.url);
          urls.current.set(item.id, { file: item.file, url: URL.createObjectURL(item.file) });
        }
        next[item.id] = urls.current.get(item.id)!.url;
        live.add(item.id);
      } else if (item.url) {
        next[item.id] = item.url;
      }
    }
    for (const [id, entry] of urls.current) {
      if (!live.has(id)) {
        URL.revokeObjectURL(entry.url);
        urls.current.delete(id);
      }
    }
    setMap(next);
  }, [files]);

  useEffect(() => {
    const current = urls.current;
    return () => current.forEach((entry) => URL.revokeObjectURL(entry.url));
  }, []);

  return map;
}

export function MaterialUploadPanel({
  files,
  links,
  onChangeFiles,
  onPatchFile,
  onChangeLinks,
  showRequired = false,
}: MaterialUploadPanelProps) {
  const { t } = useLocale();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const previews = usePreviews(files);

  const images = usableImages(files);
  const otherUploaded = files.filter((f) => f.category !== 'image' && f.uploadStatus === 'uploaded').length;
  const missing = images.length === 0;

  const upload = async (item: UploadedMaterialItem, source: File) => {
    onPatchFile(item.id, { uploadStatus: 'uploading', uploadError: undefined });
    try {
      let blob: Blob = source;
      let fileName = source.name;
      let width: number | undefined;
      let height: number | undefined;
      let qualityWarning: string | undefined;
      if (item.category === 'image') {
        const prepared = await prepareImage(source);
        ({ blob, fileName, width, height } = prepared);
        if (prepared.lowResolution && width && height) qualityWarning = t.materials.lowRes(width, height);
      }
      const prepared = blob instanceof File ? blob : new File([blob], fileName, { type: blob.type });
      const result = await uploadFile(prepared, fileName);
      onPatchFile(item.id, {
        uploadStatus: 'uploaded',
        url: result.url,
        r2ObjectKey: storageKeyFromUrl(result.url),
        mimeType: result.contentType,
        sizeBytes: result.sizeBytes,
        name: fileName,
        file: prepared,
        width,
        height,
        qualityWarning,
      });
      track('discovery_upload', { result: 'ok', kind: item.category, heic: isHeicFile(source) });
    } catch (err) {
      onPatchFile(item.id, {
        uploadStatus: 'error',
        uploadError: err instanceof Error ? err.message : t.materials.failed,
      });
      track('discovery_upload', { result: 'error', kind: item.category });
    }
  };

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const issues: string[] = [];
    const added: Array<{ item: UploadedMaterialItem; source: File }> = [];
    const known = new Set(files.map((f) => `${f.name}:${f.sizeBytes}`));
    const hasLogo = files.some((f) => f.role === 'logo');

    for (const file of Array.from(fileList)) {
      if (files.length + added.length >= MAX_FILES) {
        issues.push(t.materials.tooMany(MAX_FILES));
        break;
      }
      const category = classify(file);
      if (!category) {
        issues.push(t.materials.unsupported(file.name));
        continue;
      }
      if (file.size > MAX_SOURCE_BYTES) {
        issues.push(t.materials.tooBig(file.name));
        continue;
      }
      if (file.size === 0) {
        issues.push(t.materials.empty(file.name));
        continue;
      }
      if (known.has(`${file.name}:${file.size}`)) continue; // ignore duplicates
      known.add(`${file.name}:${file.size}`);
      const looksLikeLogo = category === 'image' && !hasLogo && /logo/i.test(file.name);
      added.push({
        source: file,
        item: {
          id: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          sizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
          category,
          role: category === 'image' ? (looksLikeLogo ? 'logo' : 'photo') : 'document',
          uploadStatus: 'uploading',
          file,
        },
      });
    }

    setProblems(issues);
    if (added.length > 0) {
      onChangeFiles([...files, ...added.map((a) => a.item)]);
      // Patches apply after the add has been dispatched.
      queueMicrotask(() => added.forEach(({ item, source }) => void upload(item, source)));
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const removeFile = (id: string) => onChangeFiles(files.filter((f) => f.id !== id));
  const setLogo = (id: string) =>
    onChangeFiles(
      files.map((f) =>
        f.category !== 'image' ? f : { ...f, role: f.id === id ? (f.role === 'logo' ? 'photo' : 'logo') : f.role === 'logo' ? 'photo' : f.role }
      )
    );

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div
        role="button"
        tabIndex={0}
        aria-label={`${t.materials.drop} ${t.materials.browse}`}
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
          {t.materials.drop} <span style={{ textDecoration: 'underline' }}>{t.materials.browse}</span>
        </p>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>{t.materials.formats}</p>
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
          {missing ? t.materials.required : t.materials.done}
        </span>
        {missing ? t.materials.missing : t.materials.added(images.length, otherUploaded)}
      </div>

      {problems.length > 0 && (
        <div className="alert" role="alert">
          {problems.join(' ')}
        </div>
      )}

      {files.length > 0 && (
        <div className="thumb-grid">
          {files.map((item) => (
            <figure key={item.id} className="thumb" data-status={item.uploadStatus} title={item.name}>
              {previews[item.id] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previews[item.id]} alt={item.name} />
              ) : (
                <>
                  <span className="badge">{item.category}</span>
                  <span className="thumb-name">{item.name}</span>
                </>
              )}
              {item.uploadStatus === 'uploading' && <span className="thumb-overlay">{t.materials.uploading}</span>}
              {item.uploadStatus === 'error' && (
                <span className="thumb-overlay is-error">
                  <span>{t.materials.failed}</span>
                  {item.file && (
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => void upload(item, item.file!)}>
                      {t.materials.retry}
                    </button>
                  )}
                </span>
              )}
              {item.category === 'image' && item.uploadStatus === 'uploaded' && (
                <button
                  type="button"
                  className={`thumb-role${item.role === 'logo' ? ' is-logo' : ''}`}
                  aria-pressed={item.role === 'logo'}
                  onClick={() => setLogo(item.id)}
                >
                  {item.role === 'logo' ? `★ ${t.materials.isLogo}` : t.materials.makeLogo}
                </button>
              )}
              {item.qualityWarning && (
                <span className="thumb-warn" title={item.qualityWarning} aria-label={item.qualityWarning}>
                  !
                </span>
              )}
              <button type="button" className="thumb-remove" aria-label={t.materials.remove(item.name)} onClick={() => removeFile(item.id)}>
                ×
              </button>
            </figure>
          ))}
        </div>
      )}

      {files.some((f) => f.qualityWarning) && (
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--accent-clay)' }}>
          {files.filter((f) => f.qualityWarning).map((f) => (
            <li key={f.id}>
              {f.name}: {f.qualityWarning}
            </li>
          ))}
        </ul>
      )}

      <LinkAdder id="material-links" links={links} onChange={onChangeLinks} label={t.materials.links} placeholder={t.materials.linksPh} />
    </div>
  );
}
