'use client';

import { useEffect, useRef, useState } from 'react';
import type { UploadedMaterialItem } from '../lib/questionnaire/questionnaire-state';

interface MaterialUploadPanelProps {
  files: UploadedMaterialItem[];
  links: string[];
  onChangeFiles: (files: UploadedMaterialItem[]) => void;
  onChangeLinks: (links: string[]) => void;
}

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per file

function classifyFileCategory(mimeType: string, name: string): UploadedMaterialItem['category'] {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) return 'pdf';
  if (mimeType.startsWith('video/')) return 'video';
  if (
    mimeType.includes('document') ||
    mimeType.includes('text') ||
    /\.(docx?|txt|csv|xlsx?|pptx?)$/i.test(name)
  ) {
    return 'document';
  }
  return 'other';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MaterialUploadPanel({
  files,
  links,
  onChangeFiles,
  onChangeLinks,
}: MaterialUploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState('');
  const [previewMap, setPreviewMap] = useState<Record<string, string>>({});

  // Recreate previews for retained File objects on mount and revoke all on unmount
  useEffect(() => {
    const nextPreviews: Record<string, string> = {};
    for (const item of files) {
      if (item.category === 'image' && item.file && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        let url = objectUrlsRef.current.get(item.id);
        if (!url) {
          url = URL.createObjectURL(item.file);
          objectUrlsRef.current.set(item.id, url);
        }
        nextPreviews[item.id] = url;
      }
    }
    setPreviewMap(nextPreviews);
  }, [files]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        for (const url of urls.values()) {
          URL.revokeObjectURL(url);
        }
      }
      urls.clear();
    };
  }, []);

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError(null);

    const added: UploadedMaterialItem[] = [];
    for (const file of Array.from(fileList)) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setUploadError(
          `"${file.name}" is larger than 25 MB. Please choose a smaller file.`
        );
        continue;
      }
      const category = classifyFileCategory(file.type, file.name);
      added.push({
        id: `mat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'application/octet-stream',
        category,
        file,
      });
    }

    if (added.length > 0) {
      onChangeFiles([...files, ...added]);
    }
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  const handleRemoveFile = (id: string) => {
    const url = objectUrlsRef.current.get(id);
    if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
      objectUrlsRef.current.delete(id);
    }
    onChangeFiles(files.filter((f) => f.id !== id));
  };

  const handleAddLink = () => {
    const trimmed = linkDraft.trim();
    if (!trimmed) return;
    if (!links.includes(trimmed)) {
      onChangeLinks([...links, trimmed]);
    }
    setLinkDraft('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div
        style={{
          border: '1px dashed var(--border-strong)',
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--bg-elevated)',
          padding: '24px 20px',
          textAlign: 'center',
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          aria-label="Upload business materials"
          accept="image/*,.pdf,.doc,.docx,.txt,.csv,.xlsx,.pptx,video/*"
          onChange={(e) => handleFilesSelected(e.target.files)}
          style={{ display: 'none' }}
        />
        <p style={{ margin: '0 0 8px 0', fontSize: 15, fontWeight: 500, color: 'var(--ink-primary)' }}>
          Photos, logos, menus, PDFs, brochures, or short videos
        </p>
        <p style={{ margin: '0 0 16px 0', fontSize: 13, color: 'var(--ink-secondary)' }}>
          Select one or more files from your computer or phone (up to 25 MB each).
        </p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="aakaar-focus-ring"
          style={{
            minHeight: 42,
            padding: '9px 18px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-ivory)',
            color: 'var(--ink-primary)',
            fontSize: 14,
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Choose files
        </button>
      </div>

      {uploadError && (
        <div
          role="alert"
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--danger-soft)',
            color: 'var(--danger)',
            fontSize: 13,
          }}
        >
          {uploadError}
        </div>
      )}

      {files.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
            Selected materials ({files.length})
          </div>
          {files.map((item) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                {previewMap[item.id] ? (
                  <img
                    src={previewMap[item.id]}
                    alt={item.name}
                    style={{
                      width: 40,
                      height: 40,
                      objectFit: 'cover',
                      borderRadius: 4,
                      border: '1px solid var(--border-hairline)',
                    }}
                  />
                ) : (
                  <span
                    className="aakaar-mono"
                    style={{
                      fontSize: 10.5,
                      textTransform: 'uppercase',
                      padding: '6px 8px',
                      borderRadius: 4,
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    {item.category}
                  </span>
                )}
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 500,
                      color: 'var(--ink-primary)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.name}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {formatBytes(item.sizeBytes)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemoveFile(item.id)}
                aria-label={`Remove ${item.name}`}
                className="aakaar-focus-ring"
                style={{
                  minHeight: 34,
                  padding: '4px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-hairline)',
                  backgroundColor: 'transparent',
                  color: 'var(--ink-secondary)',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      <div>
        <label
          style={{
            display: 'block',
            fontSize: 13.5,
            fontWeight: 500,
            color: 'var(--ink-primary)',
            marginBottom: 8,
          }}
        >
          Website, Instagram, Google Maps, or brochure links (optional)
        </label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="url"
            value={linkDraft}
            onChange={(e) => setLinkDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddLink();
              }
            }}
            placeholder="https://instagram.com/yourbusiness"
            className="aakaar-focus-ring"
            style={{
              flex: 1,
              minHeight: 42,
              padding: '8px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--ink-primary)',
              fontSize: 14,
            }}
          />
          <button
            type="button"
            onClick={handleAddLink}
            className="aakaar-focus-ring"
            style={{
              minHeight: 42,
              padding: '8px 16px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-ivory)',
              color: 'var(--ink-primary)',
              fontSize: 13.5,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Add link
          </button>
        </div>

        {links.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
            {links.map((link) => (
              <span
                key={link}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '5px 10px',
                  borderRadius: 999,
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                  fontSize: 12.5,
                  color: 'var(--ink-primary)',
                }}
              >
                {link}
                <button
                  type="button"
                  onClick={() => onChangeLinks(links.filter((l) => l !== link))}
                  aria-label={`Remove link ${link}`}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--ink-muted)',
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: 14,
                    lineHeight: 1,
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
