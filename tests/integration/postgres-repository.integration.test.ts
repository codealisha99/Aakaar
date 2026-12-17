import { describe, expect, it } from 'vitest';
import {
  createNeonDb,
  PostgresAakaarRepository,
  runMigrations,
} from '../../packages/database/src/index.js';

const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());

describe.skipIf(!hasDatabaseUrl)('PostgresAakaarRepository Integration (Neon PostgreSQL)', () => {
  it('runs migrations, persists Stage 7 BusinessSpecification, and tracks generation status + model accounting', async () => {
    await runMigrations();
    const db = createNeonDb();
    const repo = new PostgresAakaarRepository(db);

    const project = await repo.createProject({
      name: 'Morrow & Crumb PG Test',
      businessSpec: {
        businessName: 'Morrow & Crumb',
        industry: 'Bakery',
        description: 'Contemporary artisan bakery in Mysuru.',
        targetAudience: 'Quality-conscious customers',
        brandTone: 'Warm and refined',
        productsOrServices: [
          { name: 'Country Sourdough', description: 'Naturally leavened loaf', price: 'INR 320' },
        ],
        pagesRequested: ['/', '/menu', '/contact'],
        onboardingMetadata: { fixtureId: 'fixture_morrow_crumb_001' },
      },
    });

    const retrieved = await repo.getBusinessSpecification(project.id);
    expect(retrieved?.businessName).toBe('Morrow & Crumb');
    expect(retrieved?.onboardingMetadata?.fixtureId).toBe('fixture_morrow_crumb_001');

    const gen = await repo.createGeneration({
      projectId: project.id,
      goal: 'Build Morrow & Crumb website',
    });
    expect(gen.goal).toBe('Build Morrow & Crumb website');
    expect(gen.executionStatus).toBe('pending');
    expect(gen.validationStatus).toBe('pending');

    await repo.recordAgentRun({
      generationId: gen.id,
      dependsOn: [],
      agentRole: 'orchestrator',
      provider: 'mock',
      modelId: 'simulation(claude-3.5-sonnet)',
      modelCalls: 1,
      isRepair: false,
      executionMode: 'simulation',
      status: 'completed',
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });

    const runs = await repo.listAgentRuns(gen.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.provider).toBe('mock');
    expect(runs[0]?.modelCalls).toBe(1);
    expect(runs[0]?.isRepair).toBe(false);
  });
});
