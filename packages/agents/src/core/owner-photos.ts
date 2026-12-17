import type { BusinessSpecification } from '@aakaar/shared';

export interface OwnerImage {
  url: string;
  role: 'logo' | 'photo';
  name?: string;
  width?: number;
  height?: number;
}

/** Images the owner uploaded during discovery that are reachable by URL. */
export function ownerImages(spec: BusinessSpecification | undefined): OwnerImage[] {
  const refs = (spec?.assets as { uploadedAssetReferences?: unknown } | undefined)?.uploadedAssetReferences;
  if (!Array.isArray(refs)) return [];
  return refs.flatMap((ref): OwnerImage[] => {
    if (!ref || typeof ref !== 'object') return [];
    const r = ref as Record<string, unknown>;
    if (typeof r.url !== 'string' || !/^https?:\/\//.test(r.url)) return [];
    if (!String(r.mimeType ?? '').startsWith('image/')) return [];
    return [
      {
        url: r.url,
        role: r.role === 'logo' ? 'logo' : 'photo',
        name: typeof r.name === 'string' ? r.name : undefined,
        width: typeof r.width === 'number' ? r.width : undefined,
        height: typeof r.height === 'number' ? r.height : undefined,
      },
    ];
  });
}

/** Prompt block telling the designer/builder to build around the owner's real images. Empty when there are none. */
export function ownerPhotoBrief(spec: BusinessSpecification | undefined): string {
  const images = ownerImages(spec);
  if (images.length === 0) return '';
  const lines = images.map((img, i) => {
    const size = img.width && img.height ? ` (${img.width}×${img.height}${img.width < 800 ? ', small: use in a card or thumbnail, not full-bleed' : ''})` : '';
    return `${i + 1}. [${img.role}] ${img.url}${size}${img.name ? ` — "${img.name}"` : ''}`;
  });
  return [
    "OWNER PHOTOS (the business's real images — required):",
    ...lines,
    'Use these exact URLs in <img src> / CSS background-image. Use the [logo] image in the header and footer instead of a text-only wordmark.',
    'Feature the photos prominently (hero first, then gallery/sections). Never replace them with stock or placeholder art, never hotlink other images instead, and write descriptive alt text from the business context.',
  ].join('\n');
}
