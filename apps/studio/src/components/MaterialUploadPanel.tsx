'use client';

import { useEffect, useRef, useState } from 'react';
import { storageKeyFromUrl, uploadFile } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import { isHeicFile, prepareImage } from '../lib/questionnaire/image-prep';
import { isValidLink, type UploadedMaterialItem, usableImages } from '../lib/questionnaire/questionnaire-state';
import { track } from '../lib/analytics';
import { alert, badge, button, chip, cx, field, fieldLabel, focusRing } from './ui';

const OVERLAY = 'absolute inset-0 z-1 flex flex-col items-center justify-center gap-2 text-xs font-semibold';
const PILL_ON_PHOTO = 'absolute z-1 rounded-full text-white';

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
      <label className={fieldLabel} htmlFor={id}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type="url"
          inputMode="url"
          className={field}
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
        <button type="button" className={button('ghost')} onClick={add}>
          {t.links.add}
        </button>
      </div>
      {error && (
        <p className="mt-1.5 text-[12.5px] text-danger" role="alert">
          {error}
        </p>
      )}
      {links.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {links.map((link) => (
            <span key={link} className={chip}>
              {link}
              <button type="button" className="text-[15px] leading-none text-ink-muted hover:text-ink" aria-label={t.links.remove(link)} onClick={() => onChange(links.filter((l) => l !== link))}>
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
    <div className="grid gap-5">
      <div
        role="button"
        tabIndex={0}
        aria-label={`${t.materials.drop} ${t.materials.browse}`}
        data-dropzone
        className={cx(
          'cursor-pointer rounded-lg border-[1.5px] border-dashed px-6 py-9 text-center transition-colors duration-200 hover:border-olive hover:bg-olive-soft',
          dragging
            ? 'border-olive bg-olive-soft'
            : cx('bg-paper', showRequired && missing ? 'border-clay/55' : 'border-line-strong'),
          focusRing,
        )}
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
          className="hidden"
        />
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto mb-2.5 text-olive">
          <path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
        </svg>
        <p className="mb-1.5 text-base font-semibold">
          {t.materials.drop} <span className="underline">{t.materials.browse}</span>
        </p>
        <p className="text-[13px] text-ink-2">{t.materials.formats}</p>
      </div>

      <div
        role="status"
        className={cx(
          'flex items-center gap-2.5 text-[13.5px]',
          missing ? (showRequired ? 'text-danger' : 'text-ink-2') : 'text-success',
        )}
      >
        <span className={badge(missing ? 'required' : 'ok')}>
          {missing ? t.materials.required : t.materials.done}
        </span>
        {missing ? t.materials.missing : t.materials.added(images.length, otherUploaded)}
      </div>

      {problems.length > 0 && (
        <div className={alert} role="alert">
          {problems.join(' ')}
        </div>
      )}

      {files.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
          {files.map((item) => (
            <figure
              key={item.id}
              data-testid="material-thumb"
              data-status={item.uploadStatus}
              title={item.name}
              className="relative flex aspect-square flex-col items-center justify-center gap-1.5 overflow-hidden rounded-md border border-line bg-surface p-2.5 text-center"
            >
              {previews[item.id] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previews[item.id]} alt={item.name} className="absolute inset-0 size-full object-cover" />
              ) : (
                <>
                  <span className={badge()}>{item.category}</span>
                  <span className="text-[11.5px] leading-[1.3] break-all text-ink-2">{item.name}</span>
                </>
              )}
              {item.uploadStatus === 'uploading' && <span className={cx(OVERLAY, 'animate-blink bg-ivory/82 text-ink-2')}>{t.materials.uploading}</span>}
              {item.uploadStatus === 'error' && (
                <span className={cx(OVERLAY, 'bg-[rgb(253_236_236/0.92)] text-danger')}>
                  <span>{t.materials.failed}</span>
                  {item.file && (
                    <button type="button" className={button('primary', 'sm')} onClick={() => void upload(item, item.file!)}>
                      {t.materials.retry}
                    </button>
                  )}
                </span>
              )}
              {item.category === 'image' && item.uploadStatus === 'uploaded' && (
                <button
                  type="button"
                  data-testid="thumb-role"
                  className={cx(
                    PILL_ON_PHOTO,
                    'bottom-1.5 left-1.5 px-[9px] py-1 text-[11px] font-semibold',
                    item.role === 'logo' ? 'bg-olive' : 'bg-ink/72',
                    focusRing,
                  )}
                  aria-pressed={item.role === 'logo'}
                  onClick={() => setLogo(item.id)}
                >
                  {item.role === 'logo' ? `★ ${t.materials.isLogo}` : t.materials.makeLogo}
                </button>
              )}
              {item.qualityWarning && (
                <span
                  className="absolute top-1.5 left-1.5 z-1 grid size-[22px] place-items-center rounded-full bg-clay text-[13px] font-bold text-white"
                  title={item.qualityWarning}
                  aria-label={item.qualityWarning}
                >
                  !
                </span>
              )}
              <button
                type="button"
                className={cx(PILL_ON_PHOTO, 'top-1.5 right-1.5 size-[26px] bg-ink/72 text-sm leading-none', focusRing)}
                aria-label={t.materials.remove(item.name)} onClick={() => removeFile(item.id)}>
                ×
              </button>
            </figure>
          ))}
        </div>
      )}

      {files.some((f) => f.qualityWarning) && (
        <ul className="list-disc pl-[18px] text-[12.5px] text-clay">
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
