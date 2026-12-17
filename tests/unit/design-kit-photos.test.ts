import { describe, expect, it } from 'vitest';
import { findStockPhotos, orientationOf, photoBrief, wikimediaThumb } from '@aakaar/design-kit';

function jsonFetch(byHost: Record<string, (url: string) => unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const handler = Object.entries(byHost).find(([host]) => url.includes(host))?.[1];
    if (!handler) return new Response('no route', { status: 404 });
    const body = handler(url);
    return body instanceof Error
      ? new Response(body.message, { status: 500 })
      : new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}

const pexelsPhoto = (id: number, width: number, height: number) => ({
  id, width, height, url: `https://www.pexels.com/photo/${id}/`, alt: `photo ${id}`,
  photographer: 'Ada', photographer_url: 'https://www.pexels.com/@ada', src: { large2x: `https://images.pexels.com/${id}.jpg` },
});

describe('stock photos', () => {
  it('uses Pexels when a key is set and mixes orientations per query', async () => {
    const fetchImpl = jsonFetch({
      'api.pexels.com': () => ({ photos: [pexelsPhoto(1, 3000, 2000), pexelsPhoto(2, 3000, 2000), pexelsPhoto(3, 2000, 3000)] }),
    });
    const { provider, photos } = await findStockPhotos(['bread'], { env: { PEXELS_API_KEY: 'k' }, fetchImpl });
    expect(provider).toBe('pexels');
    expect(photos.map((p) => p.orientation)).toEqual(['landscape', 'portrait']);
    expect(photos[0]?.credit).toBe('Photo by Ada on Pexels');
  });

  it('falls back to Openverse without keys and keeps going when a query fails', async () => {
    const fetchImpl = jsonFetch({
      'api.openverse.org': (url) =>
        url.includes('q=bad')
          ? new Error('boom')
          : { results: [{ id: 'a', url: 'https://upload.wikimedia.org/wikipedia/commons/d/df/Loaf.jpg', width: 4000, height: 3000, title: 'Loaf', creator: 'Bo', foreign_landing_url: 'https://commons.wikimedia.org/x', license: 'by', license_version: '2.0', source: 'wikimedia' }] },
    });
    const { provider, photos, errors } = await findStockPhotos(['bread', 'bad'], { env: {}, fetchImpl });
    expect(provider).toBe('openverse');
    expect(photos).toHaveLength(1);
    expect(photos[0]?.url).toContain('/thumb/d/df/Loaf.jpg/1600px-Loaf.jpg');
    expect(photos[0]?.credit).toBe('Photo by Bo (CC BY 2.0)');
    expect(errors[0]).toMatch(/^bad:/);
  });

  it('dedupes photos across queries and respects the total cap', async () => {
    const fetchImpl = jsonFetch({ 'api.pexels.com': () => ({ photos: [pexelsPhoto(1, 3000, 2000), pexelsPhoto(2, 2000, 3000)] }) });
    const { photos } = await findStockPhotos(['a', 'b', 'c'], { env: { PEXELS_API_KEY: 'k' }, fetchImpl, maxPhotos: 5 });
    expect(new Set(photos.map((p) => p.id)).size).toBe(photos.length);
    expect(photos).toHaveLength(2);
  });

  it('classifies orientation and leaves non-Wikimedia URLs alone', () => {
    expect(orientationOf(1600, 900)).toBe('landscape');
    expect(orientationOf(900, 1600)).toBe('portrait');
    expect(orientationOf(1000, 1000)).toBe('square');
    expect(wikimediaThumb('https://example.com/a.jpg', 800)).toBe('https://example.com/a.jpg');
  });

  it('briefs the builder to hotlink, credit and not misrepresent photos', () => {
    expect(photoBrief([])).toBe('');
    const brief = photoBrief([{ id: 'x', provider: 'pexels', query: 'q', url: 'https://img/x.jpg', width: 3000, height: 2000, orientation: 'landscape', alt: 'a', photographer: 'Ada', photographerUrl: 'u', sourceUrl: 'https://src', license: 'Pexels License', credit: 'Photo by Ada on Pexels' }]);
    expect(brief).toContain('https://img/x.jpg');
    expect(brief).toContain('Hotlink');
    expect(brief).toContain('Photo credits');
    expect(brief).toMatch(/Never present a stock photo/);
  });
});
