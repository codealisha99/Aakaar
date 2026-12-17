import { test as base, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

export const API = 'http://api.e2e.test';

/** 1×1 PNG. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

/** A well-formed session token; the stubbed API accepts it. */
export const SESSION = 'e'.repeat(64);

/** Starts every page in this browser context signed in, as if the owner had already signed up. */
export const signInBrowser = (page: Page) =>
  page.addInitScript((token) => window.localStorage.setItem('aakaar.session', token), SESSION);

export interface ApiStub {
  uploads: number;
  /** When true, the next uploads fail with HTTP 503. */
  failUploads: boolean;
  drafts: Map<string, string>;
}

/** Stubs every Aakaar API endpoint the discovery flow calls, in memory. */
export async function stubApi(page: Page): Promise<ApiStub> {
  const stub: ApiStub = { uploads: 0, failUploads: false, drafts: new Map() };
  const stored = new Map<string, Buffer>();

  await page.route(`${API}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });

    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    }
    if (url.pathname === '/uploads' && req.method() === 'POST') {
      if (stub.failUploads) return json({ error: 'UPLOADS_UNAVAILABLE', message: 'Upload service unavailable.' }, 503);
      stub.uploads += 1;
      const id = randomUUID();
      stored.set(id, req.postDataBuffer() ?? PNG);
      return json({ id, url: `${API}/uploads/${id}/photo.png`, contentType: 'image/png', category: 'image', sizeBytes: 68 }, 201);
    }
    if (url.pathname.startsWith('/uploads/')) {
      const id = url.pathname.split('/')[2]!;
      return route.fulfill({ status: 200, contentType: 'image/png', body: stored.get(id) ?? PNG });
    }
    if (url.pathname === '/discovery/import') {
      return json({
        sourceUrl: 'https://morrow.example/',
        details: {
          businessName: 'Morrow & Crumb',
          description: 'Slow-fermented sourdough, baked every morning in Mysuru.',
          phone: '+91 98450 12345',
          email: 'hello@morrow.example',
          socialLinks: ['https://www.instagram.com/morrowcrumb'],
          imageUrls: [],
        },
      });
    }
    if (url.pathname === '/discovery/follow-ups') {
      return json({ followUps: ['What does a loaf cost?', 'Which neighbourhood are you in?'] });
    }
    if (url.pathname === '/auth/signup' || url.pathname === '/auth/login') {
      const body = JSON.parse(req.postData() ?? '{}') as { email?: string; name?: string };
      return json({ token: SESSION, user: { id: 'usr_e2e', email: body.email, name: body.name ?? null, createdAt: new Date().toISOString() } });
    }
    if (url.pathname === '/me/dashboard') {
      return json({
        user: { id: 'usr_e2e', email: 'owner@example.com', name: 'Asha', createdAt: new Date().toISOString() },
        usage: { websites: 0, builds: 0, changes: 0, thisMonth: 0 },
        sites: [],
      });
    }
    if (url.pathname.startsWith('/discovery/drafts/')) {
      const id = url.pathname.split('/').pop()!;
      if (req.method() === 'PUT') {
        stub.drafts.set(id, req.postData() ?? '{}');
        return json({ savedAt: new Date().toISOString() });
      }
      if (req.method() === 'DELETE') {
        stub.drafts.delete(id);
        return route.fulfill({ status: 204 });
      }
      const draft = stub.drafts.get(id);
      return draft ? route.fulfill({ status: 200, contentType: 'application/json', body: draft }) : json({ error: 'NOT_FOUND' }, 404);
    }
    return json({ error: 'NOT_STUBBED', path: url.pathname }, 404);
  });

  return stub;
}

/** The primary navigation button (Continue / Review answers / Save & review, in any language). */
export const next = (page: Page) => page.getByTestId('question-next');
export const errorBox = (page: Page) => page.getByTestId('question-validation-error');

/** Answers every required question up to (not including) the photos step. */
export async function answerUpToPhotos(page: Page) {
  await page.fill('#identity-name', 'Morrow & Crumb');
  await page.fill('#identity-industry', 'Bakery');
  await next(page).click();
  await page.getByRole('textbox').first().fill('We run a neighbourhood sourdough bakery in Mysuru.');
  await next(page).click();
  await page.getByRole('textbox').first().fill('Thirty-six hour fermentation.');
  await next(page).click();
  await page.locator('[data-choice]').first().click();
  await next(page).click();
  await page.locator('[data-choice]').first().click();
  await next(page).click();
  await page.getByLabel('Product or service 1 name').fill('Country sourdough');
  await next(page).click();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.fill('#contact-phone', '+91 98450 12345');
  await next(page).click();
  await expect(page.getByTestId('question-screen-q_business_materials')).toBeVisible();
}

export const test = base.extend<{ api: ApiStub }>({
  api: async ({ page }, use) => {
    await signInBrowser(page);
    await use(await stubApi(page));
  },
});
export { expect };
