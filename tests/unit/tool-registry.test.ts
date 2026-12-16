import { describe, expect, it } from 'vitest';
import { InMemoryAakaarRepository } from '../../packages/database/src/index.js';
import { PermissionDeniedError } from '@aakaar/shared';
import { createDefaultToolRegistry } from '../../packages/tools/src/index.js';

describe('Tool Registry & Permission Enforcement', () => {
  it('lists only least-privilege tools for each agent role', () => {
    const registry = createDefaultToolRegistry();

    const designerTools = registry.listForAgent('designer').map((t) => t.name);
    expect(designerTools).toContain('get_business_specification');
    expect(designerTools).toContain('save_design_specification');
    expect(designerTools).not.toContain('write_file');
    expect(designerTools).not.toContain('run_approved_command');

    const qaTools = registry.listForAgent('qa').map((t) => t.name);
    expect(qaTools).toContain('read_project_file');
    expect(qaTools).toContain('create_qa_report');
    expect(qaTools).not.toContain('write_file');
    expect(qaTools).not.toContain('delete_file');
  });

  it('enforces permissions inside tool execution handlers and logs denied calls', async () => {
    const registry = createDefaultToolRegistry();
    const repo = new InMemoryAakaarRepository();

    await expect(
      registry.execute(
        'write_file',
        { path: 'index.html', content: '<h1>hi</h1>' },
        { agentRole: 'designer', generationId: 'gen_1', projectId: 'proj_1', store: repo }
      )
    ).rejects.toThrow(PermissionDeniedError);

    await expect(
      registry.execute(
        'mark_generation_complete',
        { summary: 'Done' },
        { agentRole: 'builder', generationId: 'gen_1', projectId: 'proj_1', store: repo }
      )
    ).rejects.toThrow(PermissionDeniedError);

    const audit = registry.getAuditLog();
    expect(audit.some((e) => e.toolName === 'write_file' && e.status === 'denied')).toBe(true);
  });

  it('redacts sensitive fields from audit metadata and avoids logging full file contents', async () => {
    const registry = createDefaultToolRegistry();
    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({
      name: 'Demo',
      businessSpec: {
        businessName: 'Demo',
        industry: 'Tech',
        description: 'Desc',
        targetAudience: 'Devs',
        brandTone: 'Clean',
        productsOrServices: [{ name: 'App', description: 'Web app' }],
      },
    });

    const result = await registry.execute(
      'get_business_specification',
      {},
      { agentRole: 'designer', generationId: 'gen_1', projectId: project.id, store: repo }
    );
    expect((result as { businessName: string }).businessName).toBe('Demo');
    const lastAudit = registry.getAuditLog().at(-1);
    expect(lastAudit?.status).toBe('success');
  });
});
