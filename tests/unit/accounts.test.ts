import { describe, expect, it } from 'vitest';
import { createApiApp } from '../../apps/api/src/app.js';
import { hashPassword, verifyPassword } from '../../apps/api/src/passwords.js';
import { InMemoryAakaarRepository, InMemoryAuthStore } from '../../packages/database/src/index.js';

const spec = {
  businessName: 'Chai Corner',
  industry: 'Cafe',
  description: 'Tea stall',
  targetAudience: 'Commuters',
  brandTone: 'Warm',
  productsOrServices: [{ name: 'Masala chai', description: 'Hot', price: '₹20' }],
};

function setup() {
  const repo = new InMemoryAakaarRepository();
  const app = createApiApp({ repository: repo, authStore: new InMemoryAuthStore(), triggerWorkflow: async () => {} });
  const call = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
    app.request(path, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    });
  const build = async (token?: string) =>
    (await (await call('/generations', { body: { projectName: 'Chai Corner', businessSpec: spec }, token })).json()) as {
      generationId: string;
      claimToken?: string;
    };
  return { repo, call, build };
}

describe('passwords', () => {
  it('verifies only the right password', async () => {
    const stored = await hashPassword('correct horse');
    expect(stored).toMatch(/^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(await verifyPassword('correct horse', stored)).toBe(true);
    expect(await verifyPassword('wrong horse', stored)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});

describe('accounts and dashboard', () => {
  it('signs up, signs in, owns new builds, claims earlier ones and signs out', async () => {
    const { call, build } = setup();

    const anon = await build();

    const signup = await call('/auth/signup', { body: { name: 'Asha', email: ' Asha@Example.com ', password: 'chai-1234' } });
    expect(signup.status).toBe(201);
    const { token, user } = (await signup.json()) as { token: string; user: { email: string } };
    expect(user.email).toBe('asha@example.com');
    expect(JSON.stringify(user)).not.toContain('pbkdf2');

    expect((await call('/auth/signup', { body: { email: 'asha@example.com', password: 'other-pass' } })).status).toBe(409);
    expect((await call('/auth/signup', { body: { email: 'not-an-email', password: 'chai-1234' } })).status).toBe(400);
    expect((await call('/auth/signup', { body: { email: 'b@example.com', password: 'short' } })).status).toBe(400);
    expect((await call('/auth/login', { body: { email: 'asha@example.com', password: 'nope-nope' } })).status).toBe(401);
    expect((await call('/auth/login', { body: { email: 'ghost@example.com', password: 'nope-nope' } })).status).toBe(401);
    const login = await call('/auth/login', { body: { email: 'ASHA@example.com', password: 'chai-1234' } });
    expect(login.status).toBe(200);

    expect((await call('/me/dashboard')).status).toBe(401);
    expect((await call('/me/dashboard', { token: 'f'.repeat(64) })).status).toBe(401);

    const owned = await build(token);
    expect(owned.claimToken).toBeUndefined();
    expect(anon.claimToken).toMatch(/^[0-9a-f]{64}$/);

    // Knowing a site's id is not enough: the id is public, the claim token only went to the builder.
    const other = (await (await call('/auth/signup', { body: { email: 'ravi@example.com', password: 'ravi-1234' } })).json()) as { token: string };
    const stolen = await call('/me/claim', {
      body: { sites: [{ generationId: anon.generationId, claimToken: 'a'.repeat(64) }] },
      token: other.token,
    });
    expect(await stolen.json()).toEqual({ claimed: 0 });

    const claim = await call('/me/claim', {
      body: {
        sites: [
          { generationId: anon.generationId, claimToken: anon.claimToken },
          { generationId: 'gen_missing', claimToken: 'b'.repeat(64) },
        ],
      },
      token,
    });
    expect(await claim.json()).toEqual({ claimed: 1 });

    // A second account cannot take a site that is already owned, even with its token.
    expect(
      await (await call('/me/claim', { body: { sites: [{ generationId: anon.generationId, claimToken: anon.claimToken }] }, token: other.token })).json()
    ).toEqual({ claimed: 0 });

    const dash = (await (await call('/me/dashboard', { token })).json()) as {
      usage: { websites: number; builds: number; changes: number; thisMonth: number };
      sites: Array<{ state: string; industry: string }>;
    };
    expect(dash.usage).toEqual({ websites: 2, builds: 2, changes: 0, thisMonth: 2 });
    expect(dash.sites.map((s) => s.state)).toEqual(['building', 'building']);
    expect(dash.sites[0]?.industry).toBe('Cafe');

    expect((await call('/auth/logout', { method: 'POST', token })).status).toBe(200);
    expect((await call('/auth/me', { token })).status).toBe(401);
  });
});

describe('owner-only sites', () => {
  it('locks an owned site to its owner but keeps the public preview and unowned sites open', async () => {
    const { call, build } = setup();
    const owner = (await (await call('/auth/signup', { body: { email: 'own@example.com', password: 'owner-123' } })).json()) as { token: string };
    const other = (await (await call('/auth/signup', { body: { email: 'oth@example.com', password: 'other-123' } })).json()) as { token: string };

    const owned = await build(owner.token);
    const status = `/generations/${owned.generationId}/status`;
    expect((await call(status)).status).toBe(401);
    expect((await call(status, { token: other.token })).status).toBe(403);
    expect((await call(status, { token: owner.token })).status).toBe(200);
    expect((await call(`/generations/${owned.generationId}`)).status).toBe(401);
    expect(
      (await call(`/generations/${owned.generationId}/revisions`, { body: { instructions: 'Make it blue' }, token: other.token })).status
    ).toBe(403);

    const projectId = ((await (await call(`/generations/${owned.generationId}`, { token: owner.token })).json()) as {
      generation: { projectId: string };
    }).generation.projectId;
    expect((await call(`/projects/${projectId}/versions`)).status).toBe(401);
    expect((await call(`/projects/${projectId}/versions`, { token: owner.token })).status).toBe(200);

    // The preview is the published website: not locked (404 here only because nothing was built).
    expect((await call(`/generations/${owned.generationId}/preview/`)).status).not.toBe(401);

    const open = await build();
    expect((await call(`/generations/${open.generationId}/status`)).status).toBe(200);

    const list = (await (await call('/generations')).json()) as { generations: Array<{ id: string }> };
    expect(list.generations.map((g) => g.id)).toEqual([open.generationId]);
  });

  it('refuses sign-in attempts once the limiter says no', async () => {
    let allowed = 1;
    const app = createApiApp({
      repository: new InMemoryAakaarRepository(),
      authStore: new InMemoryAuthStore(),
      allowAuthAttempt: async () => allowed-- > 0,
      triggerWorkflow: async () => {},
    });
    const attempt = () =>
      app.request('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'a@example.com', password: 'whatever1' }),
      });
    expect((await attempt()).status).toBe(401);
    expect((await attempt()).status).toBe(429);
  });
});
