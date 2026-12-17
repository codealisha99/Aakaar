import { describe, expect, it } from 'vitest';
import { InMemoryObjectStorageAdapter } from '@aakaar/shared';
import { createDiscoveryApp, sniffUpload } from '../../apps/api/src/discovery.js';
import { extractBusinessDetails, isBlockedHost } from '../../apps/api/src/discovery-import.js';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const enc = (s: string) => new TextEncoder().encode(s);

function setup(fetchImpl?: typeof fetch) {
  const storage = new InMemoryObjectStorageAdapter();
  const app = createDiscoveryApp({ storage, openRouterApiKey: 'test-key', fetchImpl });
  return { app, storage };
}

describe('discovery uploads', () => {
  it('stores a real image under a server-chosen name and serves it back with safe headers', async () => {
    const { app } = setup();
    const res = await app.request('http://api.test/uploads', {
      method: 'POST',
      headers: { 'content-type': 'image/png', 'x-file-name': encodeURIComponent('Shop Front (1).PNG') },
      body: JPEG, // declared PNG, actually JPEG: the bytes win
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { url: string; contentType: string; category: string };
    expect(body.contentType).toBe('image/jpeg');
    expect(body.category).toBe('image');
    expect(body.url).toMatch(/^http:\/\/api\.test\/uploads\/[a-f0-9-]{36}\/shop-front-1\.jpg$/);

    const served = await app.request(body.url);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/jpeg');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(JPEG);
  });

  it('rejects disguised, scriptable, HEIC and oversized files', async () => {
    const { app } = setup();
    const post = (body: Uint8Array, headers: Record<string, string> = {}) =>
      app.request('http://api.test/uploads', { method: 'POST', body, headers });

    expect((await post(enc('<html><script>alert(1)</script></html>'))).status).toBe(415);
    expect((await post(enc('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'))).status).toBe(415);
    const heic = new Uint8Array([0, 0, 0, 24, ...enc('ftypheic')]);
    const heicRes = await post(heic);
    expect(heicRes.status).toBe(415);
    expect(((await heicRes.json()) as { message: string }).message).toContain('HEIC');
    expect((await post(PNG, { 'content-length': String(20 * 1024 * 1024) })).status).toBe(413);
  });

  it('accepts a clean SVG logo and serves it sandboxed', async () => {
    const { app } = setup();
    const res = await app.request('http://api.test/uploads', {
      method: 'POST',
      body: enc('<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>'),
    });
    const { url } = (await res.json()) as { url: string };
    const served = await app.request(url);
    expect(served.headers.get('content-security-policy')).toContain('sandbox');
  });

  it('refuses path tricks when serving', async () => {
    const { app } = setup();
    expect((await app.request('http://api.test/uploads/not-a-uuid/x.jpg')).status).toBe(404);
    expect((await app.request('http://api.test/uploads/00000000-0000-0000-0000-000000000000/x.exe')).status).toBe(404);
  });

  it('detects common formats from magic bytes', () => {
    expect(sniffUpload(PNG)?.ext).toBe('png');
    expect(sniffUpload(enc('%PDF-1.7 ...'))?.category).toBe('pdf');
    expect(sniffUpload(enc('hello'))).toBeNull();
  });
});

describe('website import', () => {
  const html = `<!doctype html><html><head><title>Morrow &amp; Crumb | Sourdough in Mysuru</title>
    <meta name="description" content="Slow-fermented bread, baked every morning.">
    <meta property="og:image" content="/img/shop.jpg">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Bakery","name":"Morrow & Crumb",
      "telephone":"+91 98450 12345","address":{"@type":"PostalAddress","streetAddress":"12 Temple Rd","addressLocality":"Mysuru"},
      "openingHours":["Mo-Sa 08:00-20:00"],"sameAs":["https://instagram.com/morrowcrumb"]}</script></head>
    <body><a href="mailto:hello@morrow.in?subject=hi">Email</a></body></html>`;

  it('extracts only what the page states', () => {
    const d = extractBusinessDetails(html, 'https://morrow.in/');
    expect(d.businessName).toBe('Morrow & Crumb');
    expect(d.description).toBe('Slow-fermented bread, baked every morning.');
    expect(d.phone).toBe('+91 98450 12345');
    expect(d.email).toBe('hello@morrow.in');
    expect(d.address).toBe('12 Temple Rd, Mysuru');
    expect(d.hours).toBe('Mo-Sa 08:00-20:00');
    expect(d.socialLinks).toContain('https://instagram.com/morrowcrumb');
    expect(d.imageUrls).toContain('https://morrow.in/img/shop.jpg');
  });

  it('blocks internal hosts', () => {
    for (const host of ['localhost', '127.0.0.1', '10.0.0.5', '192.168.1.4', '169.254.169.254', '[::1]', 'printer.local', 'intranet']) {
      expect(isBlockedHost(host)).toBe(true);
    }
    expect(isBlockedHost('morrow.in')).toBe(false);
    expect(isBlockedHost('8.8.8.8')).toBe(false);
  });

  it('fetches a public page, follows a safe redirect, and refuses a redirect to an internal host', async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      if (url === 'https://morrow.in/') return new Response(null, { status: 301, headers: { location: 'https://www.morrow.in/' } });
      if (url === 'https://evil.example/') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }) as unknown as typeof fetch;
    const { app } = setup(fake);
    const ok = await app.request('http://api.test/discovery/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'morrow.in' }),
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { details: { phone: string } }).details.phone).toBe('+91 98450 12345');
    expect(calls).toEqual(['https://morrow.in/', 'https://www.morrow.in/']);

    const bad = await app.request('http://api.test/discovery/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://evil.example/' }),
    });
    expect(bad.status).toBe(400);
    expect(calls).not.toContain('http://127.0.0.1/admin');
  });
});

describe('follow-up hints and transcription', () => {
  it('returns at most two validated hints and never fails the owner on bad model output', async () => {
    let reply = '{"followUps":["What do your loaves cost?","Which area of Mysuru are you in?","extra"]}';
    const fake = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), {
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const { app } = setup(fake);
    const ask = () =>
      app.request('http://api.test/discovery/follow-ups', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ questionTitle: 'Tell us about your business.', answer: 'We sell bread.' }),
      });
    // Three items violates the schema -> empty list, not an error
    expect(await (await ask()).json()).toEqual({ followUps: [] });
    reply = '{"followUps":["What do your loaves cost?"]}';
    expect(await (await ask()).json()).toEqual({ followUps: ['What do your loaves cost?'] });
  });

  it('forwards audio to the speech-to-text endpoint with a language hint', async () => {
    let sent: { model: string; language?: string; input_audio: { format: string } } | null = null;
    const fake = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ text: ' नमस्ते ' }), { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const { app } = setup(fake);
    const res = await app.request('http://api.test/discovery/transcribe?lang=hi', {
      method: 'POST',
      headers: { 'content-type': 'audio/webm;codecs=opus' },
      body: new Uint8Array(500),
    });
    expect(await res.json()).toEqual({ text: 'नमस्ते' });
    expect(sent!.input_audio.format).toBe('webm');
    expect(sent!.language).toBe('hi');
  });
});

describe('cross-device drafts', () => {
  it('saves and loads by an unguessable id and rejects malformed ids', async () => {
    const { app } = setup();
    const id = 'abcdefghijklmnopqrstuvwx';
    const put = await app.request(`http://api.test/discovery/drafts/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ savedAt: new Date().toISOString(), state: { answers: { q: 1 }, currentIndex: 3 } }),
    });
    expect(put.status).toBe(200);
    const got = (await (await app.request(`http://api.test/discovery/drafts/${id}`)).json()) as {
      state: { currentIndex: number };
    };
    expect(got.state.currentIndex).toBe(3);
    expect((await app.request('http://api.test/discovery/drafts/short')).status).toBe(404);
    expect((await app.request(`http://api.test/discovery/drafts/${id}`, { method: 'PUT', body: '{"nope":1}' })).status).toBe(400);
  });
});

describe('website import: social profile pages', () => {
  it('strips Instagram boilerplate and ignores CDN asset links', () => {
    const html = `<html><head><title>x</title>
      <meta property="og:title" content="Morrow &amp; Crumb (@morrowcrumb) • Instagram photos and videos">
      <meta name="description" content="1,204 Followers, 310 Following, 88 Posts - Morrow &amp; Crumb (@morrowcrumb) on Instagram: &quot;Sourdough, baked daily in Mysuru 🍞&quot;">
      <link rel="stylesheet" href="https://static.cdninstagram.com/rsrc.php/a.css"></head>
      <body><a href="https://www.facebook.com/morrowcrumb">fb</a></body></html>`;
    const d = extractBusinessDetails(html, 'https://www.instagram.com/morrowcrumb/');
    expect(d.businessName).toBe('Morrow & Crumb');
    expect(d.description).toBe('Sourdough, baked daily in Mysuru 🍞');
    expect(d.socialLinks).toEqual(['https://www.facebook.com/morrowcrumb']);
  });
});
