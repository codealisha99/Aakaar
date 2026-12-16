import { describe, expect, it } from 'vitest';
import { DockerSandboxProvider, SandboxManager } from '../../packages/sandbox/src/index.js';

const hasDocker = async (): Promise<boolean> => {
  try {
    await new DockerSandboxProvider().checkAvailability();
    return true;
  } catch {
    return false;
  }
};

describe('Docker Sandbox Integration', () => {
  it('creates a sandbox, writes a minimal website, builds, serves preview, verifies HTTP 200, and destroys', async () => {
    const available = await hasDocker();
    if (!available) {
      console.warn('Skipping Docker integration test: Docker daemon is not available.');
      return;
    }

    const provider = new DockerSandboxProvider();
    const manager = new SandboxManager(provider);
    const genId = `int_${Date.now()}`;

    const managed = await manager.create({
      generationId: genId,
      networkMode: 'bridge',
      previewContainerPort: 3000,
    });

    try {
      await managed.filesystem.writeFile(
        'package.json',
        JSON.stringify({
          name: 'tiny-site',
          private: true,
          type: 'module',
          scripts: { build: 'node -e "console.log(\'built\')"' },
        })
      );
      await managed.filesystem.writeFile(
        'server.mjs',
        `import http from 'node:http';
http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<h1>Sample Bakery Live</h1>');
}).listen(3000, '0.0.0.0');`
      );

      const buildRes = await managed.build.runBuild(managed.session);
      expect(buildRes.success).toBe(true);

      const preview = await managed.preview.startPreview(managed.session, {
        command: 'node',
        args: ['server.mjs'],
        containerPort: 3000,
      });

      // Give server a moment to bind
      await new Promise((r) => setTimeout(r, 500));
      const resp = await fetch(preview.url);
      expect(resp.status).toBe(200);
      const html = await resp.text();
      expect(html).toContain('Sample Bakery Live');
    } finally {
      await manager.destroy(genId);
    }
  });
});
