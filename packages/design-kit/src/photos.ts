/**
 * Real stock photos for sites whose owners supplied none. Photos are hotlinked from
 * the provider (Unsplash requires it; Pexels and Openverse allow it) and every photo
 * carries the credit the provider asks for.
 *
 * Provider order: Pexels (PEXELS_API_KEY) -> Unsplash (UNSPLASH_ACCESS_KEY) ->
 * Openverse (no key; openly licensed photos from curated sources).
 */

export type PhotoOrientation = 'landscape' | 'portrait' | 'square';
export type PhotoProvider = 'pexels' | 'unsplash' | 'openverse';

export interface StockPhoto {
  id: string;
  provider: PhotoProvider;
  query: string;
  /** Hotlink this URL exactly (sized for the web, ~1600-2000px wide). */
  url: string;
  width: number;
  height: number;
  orientation: PhotoOrientation;
  alt: string;
  photographer: string;
  photographerUrl: string;
  /** Page on the provider's site; link it in the credit. */
  sourceUrl: string;
  /** e.g. "Pexels License", "Unsplash License", "CC BY 2.0". */
  license: string;
  /** Ready-to-print credit line. */
  credit: string;
}

export interface PhotoSearchOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Photos kept per query. */
  perQuery?: number;
  /** Total cap across all queries. */
  maxPhotos?: number;
  timeoutMs?: number;
}

const DEFAULT_PER_QUERY = 2;
const DEFAULT_MAX = 10;
const DEFAULT_TIMEOUT_MS = 8000;
const UNSPLASH_UTM = 'utm_source=aakaar&utm_medium=referral';
const OPENVERSE_SOURCES = 'rawpixel,stocksnap,wikimedia,flickr';
const OPENVERSE_LICENSES = 'commercial,modification';

export function orientationOf(width: number, height: number): PhotoOrientation {
  const ratio = width / Math.max(1, height);
  if (ratio > 1.15) return 'landscape';
  if (ratio < 0.87) return 'portrait';
  return 'square';
}

async function getJson(url: string, init: RequestInit, opts: PhotoSearchOptions): Promise<unknown> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).host} responded ${res.status}`);
  return res.json();
}

interface PexelsPhoto {
  id: number; width: number; height: number; url: string; alt?: string;
  photographer: string; photographer_url: string; src: { large2x: string };
}

async function searchPexels(query: string, key: string, opts: PhotoSearchOptions): Promise<StockPhoto[]> {
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=8&size=large`;
  const data = (await getJson(url, { headers: { Authorization: key } }, opts)) as { photos?: PexelsPhoto[] };
  return (data.photos ?? []).map((p) => ({
    id: `pexels-${p.id}`,
    provider: 'pexels',
    query,
    url: p.src.large2x,
    width: p.width,
    height: p.height,
    orientation: orientationOf(p.width, p.height),
    alt: p.alt?.trim() || query,
    photographer: p.photographer,
    photographerUrl: p.photographer_url,
    sourceUrl: p.url,
    license: 'Pexels License',
    credit: `Photo by ${p.photographer} on Pexels`,
  }));
}

interface UnsplashPhoto {
  id: string; width: number; height: number; alt_description?: string | null; description?: string | null;
  urls: { regular: string }; links: { html: string; download_location: string };
  user: { name: string; links: { html: string } };
}

async function searchUnsplash(query: string, key: string, opts: PhotoSearchOptions): Promise<StockPhoto[]> {
  const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=8&content_filter=high`;
  const data = (await getJson(url, { headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' } }, opts)) as { results?: UnsplashPhoto[] };
  return (data.results ?? []).map((p) => ({
    id: `unsplash-${p.id}`,
    provider: 'unsplash',
    query,
    url: p.urls.regular,
    width: p.width,
    height: p.height,
    orientation: orientationOf(p.width, p.height),
    alt: (p.alt_description ?? p.description ?? query).trim(),
    photographer: p.user.name,
    photographerUrl: `${p.user.links.html}?${UNSPLASH_UTM}`,
    sourceUrl: `${p.links.html}?${UNSPLASH_UTM}`,
    license: 'Unsplash License',
    credit: `Photo by ${p.user.name} on Unsplash`,
    downloadLocation: p.links.download_location,
  } as StockPhoto & { downloadLocation: string }));
}

interface OpenversePhoto {
  id: string; url: string; width?: number; height?: number; title?: string;
  creator?: string; creator_url?: string; foreign_landing_url: string;
  license: string; license_version?: string; source: string; filetype?: string;
}

/** Openverse's index is small: when a specific query finds nothing, retry its first two words. */
async function searchOpenverse(query: string, opts: PhotoSearchOptions): Promise<StockPhoto[]> {
  const found = await searchOpenverseOnce(query, opts);
  const broader = query.split(/\s+/).slice(0, 2).join(' ');
  if (found.length > 0 || broader === query) return found;
  return (await searchOpenverseOnce(broader, opts)).map((p) => ({ ...p, query }));
}

async function searchOpenverseOnce(query: string, opts: PhotoSearchOptions): Promise<StockPhoto[]> {
  const params = new URLSearchParams({
    q: query,
    license_type: OPENVERSE_LICENSES,
    source: OPENVERSE_SOURCES,
    extension: 'jpg',
    size: 'large',
    mature: 'false',
    page_size: '12',
  });
  const data = (await getJson(`https://api.openverse.org/v1/images/?${params}`, {}, opts)) as { results?: OpenversePhoto[] };
  return (data.results ?? [])
    .filter((p) => p.width && p.height)
    .map((p) => {
      const license = `CC ${p.license.toUpperCase()}${p.license_version ? ` ${p.license_version}` : ''}`.replace('CC CC0', 'CC0');
      const creator = p.creator?.trim() || 'Unknown';
      return {
        id: `openverse-${p.id}`,
        provider: 'openverse' as const,
        query,
        // Wikimedia originals can be 20MB; its thumbnail service serves a web size.
        url: p.source === 'wikimedia' ? wikimediaThumb(p.url, 1600) : p.url,
        width: p.width!,
        height: p.height!,
        orientation: orientationOf(p.width!, p.height!),
        alt: p.title?.trim() || query,
        photographer: creator,
        photographerUrl: p.creator_url ?? p.foreign_landing_url,
        sourceUrl: p.foreign_landing_url,
        license,
        credit: `Photo by ${creator} (${license})`,
      };
    });
}

/** upload.wikimedia.org/wikipedia/commons/a/ab/File.jpg -> .../commons/thumb/a/ab/File.jpg/1600px-File.jpg */
export function wikimediaThumb(url: string, width: number): string {
  const m = /^(https:\/\/upload\.wikimedia\.org\/wikipedia\/commons)\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)$/.exec(url);
  if (!m) return url;
  const [, base, a, ab, file] = m;
  return `${base}/thumb/${a}/${ab}/${file}/${width}px-${file}`;
}

function providerFor(env: Record<string, string | undefined>): { name: PhotoProvider; search: (q: string, o: PhotoSearchOptions) => Promise<StockPhoto[]> } {
  const pexels = env.PEXELS_API_KEY?.trim();
  if (pexels) return { name: 'pexels', search: (q, o) => searchPexels(q, pexels, o) };
  const unsplash = env.UNSPLASH_ACCESS_KEY?.trim();
  if (unsplash) return { name: 'unsplash', search: (q, o) => searchUnsplash(q, unsplash, o) };
  return { name: 'openverse', search: searchOpenverse };
}

/**
 * Searches each query and keeps a few distinct photos per query, mixing orientations.
 * Never throws: a failed query is skipped and reported in `errors`.
 */
export async function findStockPhotos(
  queries: string[],
  options: PhotoSearchOptions = {}
): Promise<{ provider: PhotoProvider; photos: StockPhoto[]; errors: string[] }> {
  const env = options.env ?? (typeof process === 'undefined' ? {} : process.env);
  const provider = providerFor(env);
  const perQuery = options.perQuery ?? DEFAULT_PER_QUERY;
  const max = options.maxPhotos ?? DEFAULT_MAX;
  const unique = [...new Set(queries.map((q) => q.trim()).filter(Boolean))];
  // Openverse throttles anonymous bursts (429), so query it one at a time.
  const results =
    provider.name === 'openverse'
      ? await sequential(unique.map((q) => () => provider.search(q, options)))
      : await Promise.allSettled(unique.map((q) => provider.search(q, options)));
  const seen = new Set<string>();
  const photos: StockPhoto[] = [];
  const errors: string[] = [];
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      errors.push(`${unique[i]}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
      return;
    }
    const fresh = result.value.filter((p) => !seen.has(p.id));
    // Prefer one landscape and one portrait per query so layouts have both shapes.
    const picked = [
      ...fresh.filter((p) => p.orientation === 'landscape').slice(0, 1),
      ...fresh.filter((p) => p.orientation !== 'landscape').slice(0, 1),
    ];
    const rest = fresh.filter((p) => !picked.includes(p));
    for (const photo of [...picked, ...rest].slice(0, perQuery)) {
      seen.add(photo.id);
      photos.push(photo);
    }
  });
  return { provider: provider.name, photos: photos.slice(0, max), errors };
}

async function sequential<T>(tasks: (() => Promise<T>)[]): Promise<PromiseSettledResult<T>[]> {
  const out: PromiseSettledResult<T>[] = [];
  for (const task of tasks) {
    try {
      out.push({ status: 'fulfilled', value: await task() });
    } catch (reason) {
      out.push({ status: 'rejected', reason });
    }
  }
  return out;
}

/**
 * Unsplash asks apps to ping a photo's download endpoint when it is used.
 * ponytail: pings every supplied Unsplash photo; narrow to photos found in the built
 * site if Unsplash ever flags the counts.
 */
export async function reportUnsplashUse(photos: StockPhoto[], options: PhotoSearchOptions = {}): Promise<void> {
  const env = options.env ?? (typeof process === 'undefined' ? {} : process.env);
  const key = env.UNSPLASH_ACCESS_KEY?.trim();
  if (!key) return;
  const fetchImpl = options.fetchImpl ?? fetch;
  await Promise.allSettled(
    photos
      .map((p) => (p as StockPhoto & { downloadLocation?: string }).downloadLocation)
      .filter((u): u is string => Boolean(u))
      .map((u) => fetchImpl(u, { headers: { Authorization: `Client-ID ${key}` } }))
  );
}

/** Prompt block telling the builder which photos to use and how to credit them. */
export function photoBrief(photos: StockPhoto[]): string {
  if (photos.length === 0) return '';
  const lines = photos.map(
    (p, i) => `  ${i + 1}. [${p.orientation} ${p.width}x${p.height}] ${p.url}\n     alt idea: ${p.alt} | query: ${p.query} | credit: ${p.credit} (${p.sourceUrl})`
  );
  return [
    'STOCK PHOTOS (real photos found for this business; the owner supplied none):',
    '  - Use these for photo slots (heroes, product/service cards, galleries, about/founder, visit) instead of kit-art. Keep kit-art only for decorative or abstract slots, or when no photo fits.',
    '  - Hotlink the URL exactly as given (do not download, resize or alter it). Match orientation to the slot; use object-fit: cover.',
    '  - Write a specific alt text for what the photo shows in context (not the query).',
    '  - Never present a stock photo as the business\'s own staff, premises or customers in captions; caption it generically or not at all.',
    '  - Add one small "Photo credits" line in the footer listing each photographer and provider, linked to the source page.',
    ...lines,
  ].join('\n');
}
