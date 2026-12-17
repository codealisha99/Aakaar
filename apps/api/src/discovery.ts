import { type Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { ConsoleLogger, type ObjectStorageAdapter } from '@aakaar/shared';
import { extractBusinessDetails, isBlockedHost } from './discovery-import.js';

/**
 * Public endpoints that support the discovery questionnaire:
 * photo uploads, importing details from an existing website, follow-up hints,
 * voice transcription, and drafts that can be continued on another device.
 * Nothing here invents business facts: imports and transcripts are shown to the owner to confirm.
 */
export interface DiscoveryDependencies {
  storage?: ObjectStorageAdapter;
  openRouterApiKey?: string;
  /** Chat model for follow-up hints. */
  followUpModel?: string;
  /** Speech-to-text model on OpenRouter's /audio/transcriptions endpoint. */
  transcriptionModel?: string;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
}

const logger = new ConsoleLogger('AakaarDiscovery');

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const MAX_DRAFT_BYTES = 256 * 1024;
const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const DRAFT_ID_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
const UPLOAD_ID_PATTERN = /^[a-f0-9-]{36}$/;
const OPENROUTER = 'https://openrouter.ai/api/v1';
const DEFAULT_FOLLOW_UP_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
const DEFAULT_TRANSCRIPTION_MODEL = 'openai/whisper-1';

// ---------- File type detection (never trust the declared content type) ----------

export type UploadKind = { ext: string; contentType: string; category: 'image' | 'pdf' };

const startsWith = (bytes: Uint8Array, sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

export function sniffUpload(bytes: Uint8Array): UploadKind | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { ext: 'jpg', contentType: 'image/jpeg', category: 'image' };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return { ext: 'png', contentType: 'image/png', category: 'image' };
  if (ascii(bytes, 0, 4) === 'GIF8') return { ext: 'gif', contentType: 'image/gif', category: 'image' };
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') {
    return { ext: 'webp', contentType: 'image/webp', category: 'image' };
  }
  if (ascii(bytes, 4, 8) === 'ftyp' && /^(avif|avis)$/.test(ascii(bytes, 8, 12))) {
    return { ext: 'avif', contentType: 'image/avif', category: 'image' };
  }
  if (ascii(bytes, 0, 5) === '%PDF-') return { ext: 'pdf', contentType: 'application/pdf', category: 'pdf' };
  const head = new TextDecoder().decode(bytes.subarray(0, 2048)).trimStart().toLowerCase();
  if ((head.startsWith('<svg') || head.startsWith('<?xml')) && head.includes('<svg')) {
    const full = new TextDecoder().decode(bytes).toLowerCase();
    // Logos only: refuse anything scriptable.
    if (/<script|javascript:|\son[a-z]+\s*=|<foreignobject/.test(full)) return null;
    return { ext: 'svg', contentType: 'image/svg+xml', category: 'image' };
  }
  return null;
}

export function isHeic(bytes: Uint8Array): boolean {
  return ascii(bytes, 4, 8) === 'ftyp' && /^(heic|heix|hevc|mif1|msf1)$/.test(ascii(bytes, 8, 12));
}

export function safeFileStem(name: string): string {
  const stem = name.replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-');
  return stem.replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase() || 'file';
}

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

// ---------- Helpers ----------

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function readBody(c: Context, max: number): Promise<Uint8Array | 'too_large'> {
  const declared = Number(c.req.header('content-length') ?? '0');
  if (declared > max) return 'too_large';
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  return bytes.byteLength > max ? 'too_large' : bytes;
}

/**
 * Per-client fixed-window limiter.
 * ponytail: per-isolate memory, so limits are approximate across Worker instances; move to a durable store
 * (or Cloudflare's rate-limiting binding) once these endpoints see real traffic.
 */
function createLimiter(limitPerHour: number) {
  const windows = new Map<string, { start: number; count: number }>();
  return (c: Context): boolean => {
    const ip =
      c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
    const now = Date.now();
    const current = windows.get(ip);
    if (!current || now - current.start > 60 * 60 * 1000) {
      windows.set(ip, { start: now, count: 1 });
      if (windows.size > 10_000) windows.clear();
      return true;
    }
    current.count += 1;
    return current.count <= limitPerHour;
  };
}

const rateLimited = (c: Context) =>
  c.json({ error: 'RATE_LIMITED', message: 'Too many requests. Please wait a little and try again.' }, 429);

// ---------- Schemas ----------

const ImportRequestSchema = z.object({ url: z.string().trim().min(3).max(2048) });

const FollowUpRequestSchema = z.object({
  questionTitle: z.string().trim().min(1).max(300),
  answer: z.string().trim().min(1).max(4000),
  businessName: z.string().trim().max(200).optional(),
  industry: z.string().trim().max(200).optional(),
});
const FollowUpModelOutputSchema = z.object({
  followUps: z.array(z.string().trim().min(5).max(160)).max(2),
});

const DraftEnvelopeSchema = z.object({
  savedAt: z.string(),
  state: z.object({ answers: z.record(z.unknown()) }).passthrough(),
});

const AUDIO_FORMATS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mpeg': 'mp3',
};

// ---------- App ----------

export function createDiscoveryApp(deps: DiscoveryDependencies): Hono {
  const app = new Hono();
  const doFetch = deps.fetchImpl ?? fetch;
  const limits = {
    upload: createLimiter(120),
    importUrl: createLimiter(30),
    followUp: createLimiter(120),
    transcribe: createLimiter(60),
    draft: createLimiter(1200),
  };

  app.use('*', cors());

  // --- Photo & document uploads ---

  app.post('/uploads', async (c) => {
    if (!limits.upload(c)) return rateLimited(c);
    if (!deps.storage) {
      return c.json({ error: 'UPLOADS_UNAVAILABLE', message: 'File uploads are not configured on this server.' }, 503);
    }
    const body = await readBody(c, MAX_UPLOAD_BYTES);
    if (body === 'too_large') {
      return c.json({ error: 'FILE_TOO_LARGE', message: 'Files must be 8 MB or smaller.' }, 413);
    }
    if (body.byteLength === 0) return c.json({ error: 'EMPTY_FILE', message: 'This file is empty.' }, 400);
    if (isHeic(body)) {
      return c.json(
        { error: 'UNSUPPORTED_FILE', message: 'iPhone HEIC photos must be converted to JPG first.' },
        415
      );
    }
    const kind = sniffUpload(body);
    if (!kind) {
      return c.json(
        { error: 'UNSUPPORTED_FILE', message: 'Please upload a photo (JPG, PNG, WebP, GIF, AVIF, SVG) or a PDF.' },
        415
      );
    }
    let originalName = 'file';
    try {
      originalName = decodeURIComponent(c.req.header('x-file-name') ?? 'file');
    } catch {
      // keep default
    }
    const id = crypto.randomUUID();
    const fileName = `${safeFileStem(originalName)}.${kind.ext}`;
    await deps.storage.putObject(`uploads/${id}/${fileName}`, body, kind.contentType);
    const origin = new URL(c.req.url).origin;
    return c.json(
      {
        id,
        url: `${origin}/uploads/${id}/${fileName}`,
        contentType: kind.contentType,
        category: kind.category,
        sizeBytes: body.byteLength,
      },
      201
    );
  });

  app.get('/uploads/:id/:name', async (c) => {
    const { id, name } = c.req.param();
    const ext = name.split('.').pop() ?? '';
    if (!deps.storage || !UPLOAD_ID_PATTERN.test(id) || !/^[a-z0-9_-]+\.[a-z0-9]+$/.test(name) || !CONTENT_TYPE_BY_EXT[ext]) {
      return c.json({ error: 'NOT_FOUND' }, 404);
    }
    const bytes = await deps.storage.getObject(`uploads/${id}/${name}`);
    if (!bytes) return c.json({ error: 'NOT_FOUND' }, 404);
    return new Response(bytes, {
      headers: {
        'Content-Type': CONTENT_TYPE_BY_EXT[ext]!,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        // SVGs opened directly can never run script from this origin.
        ...(ext === 'svg' ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } : {}),
      },
    });
  });

  // --- Import details from an existing website ---

  app.post('/discovery/import', async (c) => {
    if (!limits.importUrl(c)) return rateLimited(c);
    const parsed = ImportRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'VALIDATION_ERROR', message: 'Please paste a web address.' }, 400);

    let target: URL;
    try {
      target = new URL(/^https?:\/\//i.test(parsed.data.url) ? parsed.data.url : `https://${parsed.data.url}`);
    } catch {
      return c.json({ error: 'INVALID_URL', message: 'That doesn’t look like a web address.' }, 400);
    }

    try {
      let response: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        if (!/^https?:$/.test(target.protocol) || (target.port && !['80', '443'].includes(target.port)) || isBlockedHost(target.hostname)) {
          return c.json({ error: 'INVALID_URL', message: 'We can only read public websites.' }, 400);
        }
        response = await doFetch(target.toString(), {
          redirect: 'manual',
          headers: { 'User-Agent': 'AakaarImporter/1.0 (+business website setup)', Accept: 'text/html' },
          signal: AbortSignal.timeout(8000),
        });
        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location) {
          target = new URL(location, target);
          continue;
        }
        break;
      }
      if (!response || !response.ok) {
        return c.json(
          { error: 'IMPORT_FAILED', message: 'We couldn’t open that page. Some sites (like Instagram) block automatic reading.' },
          422
        );
      }
      if (!(response.headers.get('content-type') ?? '').includes('html')) {
        return c.json({ error: 'IMPORT_FAILED', message: 'That link isn’t a web page we can read.' }, 422);
      }
      const html = await readCapped(response, 1_500_000);
      const details = extractBusinessDetails(html, target.toString());
      return c.json({ sourceUrl: target.toString(), details });
    } catch (err) {
      logger.warn('Website import failed', { url: target.toString(), error: err instanceof Error ? err.message : String(err) });
      return c.json({ error: 'IMPORT_FAILED', message: 'We couldn’t read that page. You can still type your answers.' }, 422);
    }
  });

  // --- Follow-up hints ---

  app.post('/discovery/follow-ups', async (c) => {
    if (!limits.followUp(c)) return rateLimited(c);
    if (!deps.openRouterApiKey) return c.json({ followUps: [] });
    const parsed = FollowUpRequestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'VALIDATION_ERROR' }, 400);
    const { questionTitle, answer, businessName, industry } = parsed.data;

    try {
      const res = await doFetch(`${OPENROUTER}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${deps.openRouterApiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12_000),
        body: JSON.stringify({
          model: deps.followUpModel ?? DEFAULT_FOLLOW_UP_MODEL,
          temperature: 0.3,
          max_tokens: 220,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: [
                'A small business owner is answering questions so a website can be built for them.',
                'Suggest at most 2 short follow-up questions (under 120 characters) that would make their answer more useful on a website:',
                'missing specifics such as prices, locations, years, numbers, or names of signature products.',
                'Never write content for them and never assume facts. If the answer is already specific, return an empty list.',
                'Reply in the same language as the answer. Output JSON only: {"followUps": ["..."]}.',
              ].join(' '),
            },
            {
              role: 'user',
              content: `Business: ${businessName ?? 'unknown'} (${industry ?? 'unknown type'})\nQuestion: ${questionTitle}\nTheir answer: """${answer}"""`,
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`OpenRouter ${res.status}`);
      const payload = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = payload.choices?.[0]?.message?.content ?? '{}';
      const json = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      const output = FollowUpModelOutputSchema.safeParse(json);
      return c.json({ followUps: output.success ? output.data.followUps : [] });
    } catch (err) {
      // Hints are optional: never block the owner because of them.
      logger.warn('Follow-up hints failed', { error: err instanceof Error ? err.message : String(err) });
      return c.json({ followUps: [] });
    }
  });

  // --- Voice transcription (for browsers without built-in speech recognition) ---

  app.post('/discovery/transcribe', async (c) => {
    if (!limits.transcribe(c)) return rateLimited(c);
    if (!deps.openRouterApiKey) {
      return c.json({ error: 'TRANSCRIPTION_UNAVAILABLE', message: 'Voice input is not available right now.' }, 503);
    }
    const mime = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const format = AUDIO_FORMATS[mime];
    if (!format) return c.json({ error: 'UNSUPPORTED_AUDIO', message: 'Unsupported recording format.' }, 415);
    const body = await readBody(c, MAX_AUDIO_BYTES);
    if (body === 'too_large') {
      return c.json({ error: 'AUDIO_TOO_LONG', message: 'Please keep recordings under about 3 minutes.' }, 413);
    }
    if (body.byteLength < 200) return c.json({ error: 'EMPTY_AUDIO', message: 'We didn’t hear anything.' }, 400);
    const language = c.req.query('lang') === 'hi' ? 'hi' : c.req.query('lang') === 'en' ? 'en' : undefined;

    try {
      const res = await doFetch(`${OPENROUTER}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${deps.openRouterApiKey}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model: deps.transcriptionModel ?? DEFAULT_TRANSCRIPTION_MODEL,
          input_audio: { data: toBase64(body), format },
          ...(language ? { language } : {}),
        }),
      });
      if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const payload = (await res.json()) as { text?: string };
      return c.json({ text: (payload.text ?? '').trim() });
    } catch (err) {
      logger.error('Transcription failed', { error: err instanceof Error ? err.message : String(err) });
      return c.json({ error: 'TRANSCRIPTION_FAILED', message: 'We couldn’t transcribe that. Please try again or type.' }, 502);
    }
  });

  // --- Drafts that continue on another device (link-based; whoever holds the link can open it) ---

  app.put('/discovery/drafts/:id', async (c) => {
    if (!limits.draft(c)) return rateLimited(c);
    const id = c.req.param('id');
    if (!DRAFT_ID_PATTERN.test(id)) return c.json({ error: 'INVALID_ID' }, 400);
    if (!deps.storage) return c.json({ error: 'DRAFTS_UNAVAILABLE' }, 503);
    const body = await readBody(c, MAX_DRAFT_BYTES);
    if (body === 'too_large') return c.json({ error: 'DRAFT_TOO_LARGE' }, 413);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return c.json({ error: 'VALIDATION_ERROR' }, 400);
    }
    const parsed = DraftEnvelopeSchema.safeParse(parsedJson);
    if (!parsed.success) return c.json({ error: 'VALIDATION_ERROR' }, 400);
    const savedAt = new Date().toISOString();
    await deps.storage.putObject(
      `drafts/${id}.json`,
      JSON.stringify({ ...parsed.data, savedAt }),
      'application/json'
    );
    return c.json({ savedAt });
  });

  app.get('/discovery/drafts/:id', async (c) => {
    if (!limits.draft(c)) return rateLimited(c);
    const id = c.req.param('id');
    if (!DRAFT_ID_PATTERN.test(id) || !deps.storage) return c.json({ error: 'NOT_FOUND' }, 404);
    const bytes = await deps.storage.getObject(`drafts/${id}.json`);
    if (!bytes) return c.json({ error: 'NOT_FOUND' }, 404);
    const envelope = DraftEnvelopeSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (!envelope.success || Date.now() - Date.parse(envelope.data.savedAt) > DRAFT_MAX_AGE_MS) {
      await deps.storage.deleteObject(`drafts/${id}.json`);
      return c.json({ error: 'NOT_FOUND' }, 404);
    }
    return c.json(envelope.data, 200, { 'Cache-Control': 'no-store' });
  });

  app.delete('/discovery/drafts/:id', async (c) => {
    const id = c.req.param('id');
    if (!DRAFT_ID_PATTERN.test(id) || !deps.storage) return c.json({ error: 'NOT_FOUND' }, 404);
    await deps.storage.deleteObject(`drafts/${id}.json`);
    return c.body(null, 204);
  });

  return app;
}

async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const merged = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const slice = chunk.subarray(0, merged.length - offset);
    merged.set(slice, offset);
    offset += slice.length;
    if (offset >= merged.length) break;
  }
  return new TextDecoder().decode(merged);
}
