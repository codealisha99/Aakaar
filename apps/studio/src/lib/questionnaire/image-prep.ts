/**
 * Prepares a photo in the browser before upload:
 * converts iPhone HEIC to JPEG, shrinks very large photos, and measures resolution for a quality hint.
 */

const MAX_EDGE = 2400;
const MAX_UNTOUCHED_BYTES = 2.5 * 1024 * 1024;
export const LOW_RES_EDGE = 800;

export interface PreparedImage {
  blob: Blob;
  fileName: string;
  width?: number;
  height?: number;
  /** Set when the photo will likely look soft on large screens. */
  lowResolution: boolean;
}

export const isHeicFile = (file: File): boolean =>
  /image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);

const renameExt = (name: string, ext: string) => `${name.replace(/\.[^.]*$/, '') || 'photo'}.${ext}`;

async function measure(blob: Blob): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality)
  );
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  let blob: Blob = file;
  let fileName = file.name;

  if (isHeicFile(file)) {
    // Loaded only when needed: the converter is large.
    const { heicTo } = await import('heic-to/next');
    blob = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.9 });
    fileName = renameExt(file.name, 'jpg');
  }

  // SVG logos are vectors: upload as they are.
  if (blob.type === 'image/svg+xml' || /\.svg$/i.test(fileName)) {
    return { blob, fileName, lowResolution: false };
  }

  const bitmap = await measure(blob);
  if (!bitmap) return { blob, fileName, lowResolution: false };
  const { width, height } = bitmap;
  const longEdge = Math.max(width, height);

  if (longEdge > MAX_EDGE || blob.size > MAX_UNTOUCHED_BYTES) {
    const scale = Math.min(1, MAX_EDGE / longEdge);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // Keep PNG for small graphics with transparency (logos); photos become JPEG.
    const keepPng = blob.type === 'image/png' && blob.size < MAX_UNTOUCHED_BYTES * 2 && longEdge <= MAX_EDGE;
    blob = await canvasToBlob(canvas, keepPng ? 'image/png' : 'image/jpeg', 0.86);
    if (!keepPng) fileName = renameExt(fileName, 'jpg');
    bitmap.close();
    return { blob, fileName, width: canvas.width, height: canvas.height, lowResolution: false };
  }

  bitmap.close();
  return { blob, fileName, width, height, lowResolution: longEdge < LOW_RES_EDGE };
}
