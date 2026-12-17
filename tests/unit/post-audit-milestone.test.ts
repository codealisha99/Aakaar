import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import {
  BusinessSpecification,
  DesignSpecification,
  SandboxSession,
} from '@aakaar/shared';
import {
  FilesystemObjectStorageAdapter,
  InMemoryAakaarRepository,
} from '../../packages/database/src/index.js';
import { SandboxManager } from '../../packages/sandbox/src/core/manager.js';
import type { SandboxProvider } from '../../packages/sandbox/src/core/provider.js';
import {
  createDefaultToolRegistry,
  PlaywrightBrowserController,
} from '../../packages/tools/src/index.js';
import {
  GenerationWorkflowRunner,
  validateDesignCompliance,
} from '../../packages/workflow/src/index.js';

const tempDirs: string[] = [];
const servers: http.Server[] = [];

async function makeTempDir(prefix = 'aakaar-milestone-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startMutableServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<string> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Invalid address');
  return `http://127.0.0.1:${addr.port}`;
}

function makeFakeSession(workspacePath: string): SandboxSession {
  const now = new Date().toISOString();
  return {
    id: 'sbx_milestone',
    generationId: 'gen_milestone',
    provider: 'local-test',
    workspacePath,
    status: 'ready',
    createdAt: now,
    updatedAt: now,
  };
}

afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const SPEC: DesignSpecification = {
  version: 1,
  designDirection: 'Warm editorial',
  brandInterpretation: 'Craft',
  colorTokens: {
    primary: '#3B2314',
    secondary: '#B85D3B',
    accent: '#6B705C',
    background: '#FBF7F0',
    surface: '#FFFFFF',
    textPrimary: '#2B2623',
    textSecondary: '#5C524C',
  },
  typography: { headingFont: 'Georgia, serif', bodyFont: 'system-ui, sans-serif', scale: { h1: '2.5rem' } },
  spacingSystem: { unit: '8px', sectionPadding: '48px 24px', containerMaxWidth: '1120px' },
  pageStructure: [
    { route: '/', title: 'Home', sections: [{ name: 'Hero', purpose: 'Intro', contentSummary: 'Morrow & Crumb' }] },
    { route: '/contact', title: 'Contact', sections: [{ name: 'Contact', purpose: 'Enquiry', contentSummary: 'Form' }] },
  ],
  componentSpecifications: [{ name: 'SiteHeader', purpose: 'Nav', props: [], behavior: 'Nav' }],
  responsiveRules: ['Mobile stack'],
  interactionRequirements: ['Working navigation and enquiry form'],
  accessibilityRequirements: ['Landmarks'],
  sourceReferences: [],
  assumptions: [],
};

const VALID_CSS = `:root{--p:#3B2314;--s:#B85D3B;--a:#6B705C;--bg:#FBF7F0;--sf:#FFFFFF;--tp:#2B2623;--ts:#5C524C}body{font-family:system-ui,sans-serif;background:var(--bg);color:var(--tp)}h1{font-family:Georgia,serif}:focus-visible{outline:2px solid var(--s)}@media(max-width:768px){body{padding:8px}}`;

describe('P2 Regression & Verification Suite', () => {
  it('1 & 2. uses fresh BrowserContext per QA execution and detects persistent 404 across independent runs', async () => {
    let serveFavicon = false;
    const url = await startMutableServer((req, res) => {
      if (req.url === '/favicon.ico') {
        if (!serveFavicon) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html lang="en"><head><title>T</title></head><body><header><nav><a href="/">Home</a></nav></header><main><h1>Hello</h1></main><footer>F</footer></body></html>`);
    });

    const browser = new PlaywrightBrowserController(await makeTempDir('qa-ctx-'));
    try {
      // Run 1: 404 detected
      const qa1 = await browser.runFullBrowserQA(url);
      expect(qa1.status).toBe('failed');
      expect(qa1.qaExecutionId).toBeTruthy();
      expect(qa1.browserContextId).toBeTruthy();

      // Run 2 (still broken): persistent 404 MUST still fail (not hidden by cached page!)
      const qa2 = await browser.runFullBrowserQA(url);
      expect(qa2.status).toBe('failed');
      expect(qa2.qaExecutionId).not.toBe(qa1.qaExecutionId);
      expect(qa2.browserContextId).not.toBe(qa1.browserContextId);

      // Repair favicon -> Run 3 passes in fresh context
      serveFavicon = true;
      const qa3 = await browser.runFullBrowserQA(url);
      expect(qa3.status).toBe('passed');
      expect(qa3.browserContextId).not.toBe(qa2.browserContextId);
    } finally {
      await browser.close();
    }
  }, 15_000);

  it('3 & 4 & 5 & 6. rejects no-op Builder repair, verifies real file changes, and preserves authoritative browser QA', async () => {
    let allowFavicon = false;
    const url = await startMutableServer((req, res) => {
      if (req.url === '/favicon.ico') {
        res.writeHead(allowFavicon ? 204 : 404);
        res.end();
        return;
      }
      if (req.url === '/styles.css') {
        res.writeHead(200, { 'Content-Type': 'text/css' });
        res.end(VALID_CSS);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>T</title><link rel="stylesheet" href="/styles.css"/></head><body><header class="site-header"><nav><a href="/">Home</a><a href="/contact">Contact</a></nav></header><main><section id="hero"><h1>Morrow &amp; Crumb</h1></section><section id="contact"><form><label for="n">Name</label><input id="n" type="text"/><button type="submit">Send</button></form></section></main><footer>F</footer></body></html>`);
    });

    // Case A: No-op repair is rejected
    const wsNoOp = await makeTempDir('ws-noop-');
    await fs.writeFile(path.join(wsNoOp, 'styles.css'), VALID_CSS);
    await fs.writeFile(
      path.join(wsNoOp, 'index.html'),
      `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>T</title><link rel="stylesheet" href="/styles.css"/></head><body><header class="site-header"><nav><a href="/">Home</a><a href="/contact">Contact</a></nav></header><main><section id="hero"><h1>Morrow &amp; Crumb</h1></section></main><footer>F</footer></body></html>`
    );
    await fs.writeFile(
      path.join(wsNoOp, 'contact.html'),
      `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Contact</title><link rel="stylesheet" href="/styles.css"/></head><body><header class="site-header"><nav><a href="/">Home</a></nav></header><main><section id="contact"><form><label for="n">Name</label><input id="n" type="text"/><button type="submit">Send</button></form></section></main><footer>F</footer></body></html>`
    );

    const repoNoOp = new InMemoryAakaarRepository();
    const pNoOp = await repoNoOp.createProject({
      name: 'NoOp',
      businessSpec: {
        businessName: 'Morrow & Crumb',
        industry: 'Bakery',
        description: 'Bakery',
        targetAudience: 'All',
        brandTone: 'Warm',
        productsOrServices: [],
      },
    });
    const gNoOp = await repoNoOp.createGeneration({ projectId: pNoOp.id });
    const browserNoOp = new PlaywrightBrowserController(await makeTempDir('shots-noop-'));
    const smNoOp = new SandboxManager({
      name: 'local-test',
      createSandbox: async () => makeFakeSession(wsNoOp),
      execCommand: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', durationMs: 1, timedOut: false }),
      destroySandbox: async () => {},
    } satisfies SandboxProvider);

    try {
      const runnerNoOp = new GenerationWorkflowRunner({
        repository: repoNoOp,
        toolRegistry: createDefaultToolRegistry(),
        sandboxManager: smNoOp,
        browserController: browserNoOp,
        storage: new FilesystemObjectStorageAdapter(await makeTempDir('art-noop-')),
        models: {
          orchestrator: new MockLanguageModelV1({
            doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify({ decision: 'delegate', agent: 'designer', reason: 'step' }) }),
          }),
          designer: new MockLanguageModelV1({
            doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify(SPEC) }),
          }),
          builder: new MockLanguageModelV1({
            doGenerate: async () => ({
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 1, completionTokens: 1 },
              text: JSON.stringify({
                filesCreated: [],
                filesModified: [],
                dependenciesAdded: [],
                buildResult: { success: true, exitCode: 0, summary: 'No-op' },
                errorsEncountered: [],
                remainingWork: [],
                previewInfo: { status: 'running', port: 3000, url },
              }),
            }),
          }),
          // Even if QAAgent claims passed, browser failure cannot be overwritten!
          qa: new MockLanguageModelV1({
            doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify({ status: 'passed', summary: 'Mocked pass', issues: [], checksRun: [] }) }),
          }),
        },
      });
      const resNoOp = await runnerNoOp.run({ generationId: gNoOp.id, projectId: pNoOp.id });
      expect(resNoOp.status).toBe('failed');
      expect(resNoOp.errorMessage).toContain('No-op repair rejected');
      const savedQa = await repoNoOp.getQAReport(gNoOp.id);
      expect(savedQa?.status).toBe('failed');
      expect(savedQa?.summary).toContain('Real Playwright QA failed');
      expect(savedQa?.agentSummary).toBe('Mocked pass');
    } finally {
      await browserNoOp.close();
    }

    // Case B: Real file change resolves failure and passes independent re-QA
    let bTurn = 0;
    const repoFix = new InMemoryAakaarRepository();
    const pFix = await repoFix.createProject({
      name: 'Fix',
      businessSpec: {
        businessName: 'Morrow & Crumb',
        industry: 'Bakery',
        description: 'Bakery',
        targetAudience: 'All',
        brandTone: 'Warm',
        productsOrServices: [],
      },
    });
    const gFix = await repoFix.createGeneration({ projectId: pFix.id });
    const browserFix = new PlaywrightBrowserController(await makeTempDir('shots-fix-'));
    const smFix = new SandboxManager({
      name: 'local-test',
      createSandbox: async () => makeFakeSession(wsNoOp),
      execCommand: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', durationMs: 1, timedOut: false }),
      destroySandbox: async () => {},
    } satisfies SandboxProvider);
    try {
      const runnerFix = new GenerationWorkflowRunner({
        repository: repoFix,
        toolRegistry: createDefaultToolRegistry(),
        sandboxManager: smFix,
        browserController: browserFix,
        storage: new FilesystemObjectStorageAdapter(await makeTempDir('art-fix-')),
        models: {
          orchestrator: new MockLanguageModelV1({
            doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify({ decision: 'delegate', agent: 'designer', reason: 'step' }) }),
          }),
          designer: new MockLanguageModelV1({
            doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify(SPEC) }),
          }),
          builder: new MockLanguageModelV1({
            doGenerate: async () => {
              bTurn++;
              if (bTurn === 2) {
                allowFavicon = true;
                await fs.writeFile(path.join(wsNoOp, 'favicon-fix.txt'), 'fixed');
              }
              return {
                rawCall: { rawPrompt: null, rawSettings: {} },
                finishReason: 'stop',
                usage: { promptTokens: 1, completionTokens: 1 },
                text: JSON.stringify({
                  filesCreated: bTurn === 2 ? ['favicon-fix.txt'] : [],
                  filesModified: [],
                  dependenciesAdded: [],
                  buildResult: { success: true, exitCode: 0, summary: 'Built' },
                  errorsEncountered: [],
                  remainingWork: [],
                  previewInfo: { status: 'running', port: 3000, url },
                }),
              };
            },
          }),
          qa: new MockLanguageModelV1({
            doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify({ status: 'passed', summary: 'QA evaluated', issues: [], checksRun: [] }) }),
          }),
        },
      });
      const resFix = await runnerFix.run({ generationId: gFix.id, projectId: pFix.id });
      expect(resFix.status).toBe('completed');
      const finalQa = await repoFix.getQAReport(gFix.id);
      expect(finalQa?.initialQaOutcome).toBe('failed');
      expect(finalQa?.postRepairQaOutcome).toBe('passed');
      expect(finalQa?.originalFailuresResolved).toBe(true);
    } finally {
      await browserFix.close();
    }
  }, 15_000);

  it('7 & 8 & 9. detects prompt leakage, duplicate page content, and missing /contact enquiry form', async () => {
    const dir = await makeTempDir('content-checks-');
    await fs.writeFile(path.join(dir, 'styles.css'), VALID_CSS);
    await fs.writeFile(
      path.join(dir, 'index.html'),
      `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Home</title><link rel="stylesheet" href="/styles.css"/></head><body><header class="site-header"><nav><a href="/">Home</a><a href="/contact">Contact</a></nav></header><main><section id="hero"><h1>Morrow &amp; Crumb</h1><p>Create a complete, distinctive website for Morrow &amp; Crumb.</p></section></main><footer>F</footer></body></html>`
    );
    await fs.writeFile(
      path.join(dir, 'contact.html'),
      `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Contact</title><link rel="stylesheet" href="/styles.css"/></head><body><header class="site-header"><nav><a href="/">Home</a><a href="/contact">Contact</a></nav></header><main><section id="contact"><h1>Contact</h1><p>Create a complete, distinctive website for Morrow &amp; Crumb.</p></section></main><footer>F</footer></body></html>`
    );

    const biz: BusinessSpecification = {
      businessName: 'Morrow & Crumb',
      industry: 'Bakery',
      description: 'Artisan bakery',
      targetAudience: 'Locals',
      brandTone: 'Warm',
      productsOrServices: [{ name: 'Country Sourdough', description: 'Loaf', price: 'INR 320' }],
    };

    const report = await validateDesignCompliance(dir, SPEC, undefined, biz);
    expect(report.overallStatus).toBe('failed');
    expect(report.violations.some((v) => v.requirementId === 'content:prompt-leakage')).toBe(true);
    expect(report.violations.some((v) => v.requirementId === 'content:duplicate-pages')).toBe(true);
    expect(report.violations.some((v) => v.requirementId === 'content:contact-form-missing')).toBe(true);
    expect(report.violations.some((v) => v.requirementId === 'content:missing-products')).toBe(true);
  });
});
