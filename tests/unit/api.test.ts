import { describe, expect, it } from 'vitest';
import { createApiApp } from '../../apps/api/src/app.js';
import { InMemoryAakaarRepository } from '../../packages/database/src/index.js';

describe('Hono API Routes', () => {
  it('creates a generation, returns 202 with generationId, and exposes status/agents/tasks', async () => {
    const repo = new InMemoryAakaarRepository();
    let triggeredId = '';

    const app = createApiApp({
      repository: repo,
      triggerWorkflow: async ({ generationId }) => {
        triggeredId = generationId;
      },
    });

    const createRes = await app.request('/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectName: 'Sample Bakery',
        businessSpec: {
          businessName: 'Sample Bakery',
          industry: 'Bakery',
          description: 'Artisan sourdough',
          targetAudience: 'Local residents',
          brandTone: 'Warm',
          productsOrServices: [{ name: 'Loaf', description: 'Country sourdough', price: '$8' }],
        },
      }),
    });

    expect(createRes.status).toBe(202);
    const created = (await createRes.json()) as { generationId: string; status: string };
    expect(created.generationId).toMatch(/^gen_/);
    expect(triggeredId).toBe(created.generationId);

    const statusRes = await app.request(`/generations/${created.generationId}/status`);
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as { generationId: string; status: string };
    expect(statusJson.status).toBe('pending');

    const agentsRes = await app.request(`/generations/${created.generationId}/agents`);
    expect(agentsRes.status).toBe(200);

    const tasksRes = await app.request(`/generations/${created.generationId}/tasks`);
    expect(tasksRes.status).toBe(200);

    const notFoundRes = await app.request('/generations/gen_missing');
    expect(notFoundRes.status).toBe(404);
  });

  it('returns 400 on invalid POST /generations payload', async () => {
    const repo = new InMemoryAakaarRepository();
    const app = createApiApp({
      repository: repo,
      triggerWorkflow: async () => {},
    });

    const badRes = await app.request('/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectName: '' }),
    });
    expect(badRes.status).toBe(400);
  });
});
