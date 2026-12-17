import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import {
  DesignSpecification,
  SandboxSession,
} from '@aakaar/shared';
import {
  FilesystemObjectStorageAdapter,
  InMemoryAakaarRepository,
} from '../../packages/database/src/index.js';
import { BuildManager } from '../../packages/sandbox/src/build/index.js';
import { SandboxManager } from '../../packages/sandbox/src/core/manager.js';
import type { ExecCommandResult, SandboxProvider } from '../../packages/sandbox/src/core/provider.js';
import { SandboxTerminal } from '../../packages/sandbox/src/terminal/index.js';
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

async function makeTempDir(prefix = 'aakaar-test-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeFakeSession(workspacePath: string): SandboxSession {
  const now = new Date().toISOString();
  return {
    id: 'sbx_test',
    generationId: 'gen_test',
    provider: 'local-test',
    workspacePath,
    status: 'ready',
    createdAt: now,
    updatedAt: now,
  };
}

function makeBuildManager(execFn?: (cmd: string, args: string[]) => Promise<ExecCommandResult>): BuildManager {
  const provider: SandboxProvider = {
    name: 'local-test',
    createSandbox: async (opts) => makeFakeSession(opts.workspaceRoot),
    execCommand: async (_session, command, args) =>
      execFn
        ? execFn(command, args)
        : { exitCode: 0, stdout: 'ok', stderr: '', durationMs: 5, timedOut: false },
    destroySandbox: async () => {},
  };
  return new BuildManager(new SandboxTerminal(provider));
}

async function startTempServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<string> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Invalid server address');
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!;
    await fs.rm(d, { recursive: true, force: true });
  }
});

const BASE_SPEC: DesignSpecification = {
  version: 1,
  designDirection: 'Warm editorial',
  brandInterpretation: 'Craft',
  colorTokens: {
    primary: '#7C3F1D',
    secondary: '#A6633C',
    accent: '#D97706',
    background: '#FBF7F2',
    surface: '#FFFFFF',
    textPrimary: '#2E2520',
    textSecondary: '#6B5B53',
  },
  typography: {
    headingFont: 'Georgia, serif',
    bodyFont: 'system-ui, sans-serif',
    scale: { h1: '2.5rem', body: '1rem' },
  },
  spacingSystem: {
    unit: '8px',
    sectionPadding: '48px 24px',
    containerMaxWidth: '1040px',
  },
  pageStructure: [
    {
      route: '/',
      title: 'Home',
      sections: [
        { name: 'Hero', purpose: 'Intro', contentSummary: 'Hero headline' },
        { name: 'Visit', purpose: 'Location', contentSummary: 'Address and inquiry form' },
      ],
    },
    {
      route: '/menu',
      title: 'Menu',
      sections: [{ name: 'Menu', purpose: 'Items', contentSummary: 'Product cards' }],
    },
  ],
  componentSpecifications: [
    { name: 'MenuCard', purpose: 'Item card', props: ['title'], behavior: 'Static' },
  ],
  responsiveRules: ['Mobile stack below 768px'],
  interactionRequirements: ['Navigation links and contact form submission'],
  accessibilityRequirements: ['Landmarks and labels'],
  sourceReferences: [],
  assumptions: [],
};

const VALID_CSS = `
:root { --p: #7C3F1D; --s: #A6633C; --a: #D97706; --bg: #FBF7F2; --sf: #FFFFFF; --tp: #2E2520; --ts: #6B5B53; }
body { font-family: system-ui, sans-serif; background: var(--bg); color: var(--tp); }
h1, h2 { font-family: Georgia, serif; }
:focus-visible { outline: 2px solid var(--a); }
@media (max-width: 768px) { body { padding: 8px; } }
`;

const VALID_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Test Site</title><link rel="stylesheet" href="/styles.css" /></head>
<body>
<header><nav><a href="/">Home</a><a href="/menu">Menu</a></nav></header>
<main>
  <section id="hero"><h1>Hero</h1></section>
  <section id="menu"><article class="menu-card">Item</article></section>
  <section id="visit"><h2>Visit</h2><form><label for="n">Name</label><input id="n" type="text" /><button type="submit">Send</button></form></section>
</main>
<footer><p>Footer</p></footer>
</body>
</html>`;

describe('Generation Pipeline Reliability & Validation Gates', () => {
  it('1. detects missing required page route', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'styles.css'), VALID_CSS);
    await fs.writeFile(
      path.join(dir, 'index.html'),
      VALID_HTML.replace('<a href="/menu">Menu</a>', '')
    );
    const report = await validateDesignCompliance(dir, BASE_SPEC);
    expect(report.overallStatus).toBe('failed');
    expect(report.violations.some((v) => v.requirementId === 'page:/menu')).toBe(true);
  });

  it('2. detects missing required section', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'styles.css'), VALID_CSS);
    await fs.writeFile(
      path.join(dir, 'index.html'),
      VALID_HTML.replace(/<section id="visit">[\s\S]*?<\/section>/, '')
    );
    const report = await validateDesignCompliance(dir, BASE_SPEC);
    expect(report.overallStatus).toBe('failed');
    expect(report.violations.some((v) => v.requirementId === 'section:/:Visit')).toBe(true);
  });

  it('3. detects missing design tokens', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'styles.css'), 'body { color: #000000; } @media (max-width: 768px) {}');
    await fs.writeFile(path.join(dir, 'index.html'), VALID_HTML);
    const report = await validateDesignCompliance(dir, BASE_SPEC);
    expect(report.overallStatus).toBe('failed');
    expect(report.violations.some((v) => v.category === 'design_tokens')).toBe(true);
  });

  it('4. detects missing navigation or form interaction', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'styles.css'), VALID_CSS);
    await fs.writeFile(
      path.join(dir, 'index.html'),
      VALID_HTML.replace(/<nav>[\s\S]*?<\/nav>/, '').replace(/<form>[\s\S]*?<\/form>/, '')
    );
    const report = await validateDesignCompliance(dir, BASE_SPEC);
    expect(report.overallStatus).toBe('failed');
    expect(report.violations.some((v) => v.category === 'navigation_interaction')).toBe(true);
  });

  it('5. detects invalid HTML structure and unbalanced CSS braces', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'index.html'), '<div>incomplete');
    await fs.writeFile(path.join(dir, 'styles.css'), 'body { color: red;');
    const bm = makeBuildManager();
    const res = await bm.validateProjectBuild(makeFakeSession(dir), dir);
    expect(res.passed).toBe(false);
    expect(res.staticChecks.find((c) => c.name === 'html-structure')?.passed).toBe(false);
    expect(res.staticChecks.find((c) => c.name === 'css-syntax')?.passed).toBe(false);
  });

  it('6. detects broken local asset and anchor references', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(
      path.join(dir, 'index.html'),
      `<!doctype html><html lang="en"><head><title>X</title></head><body><img src="/missing.png" alt="m" /><a href="#nonexistent">Go</a></body></html>`
    );
    const bm = makeBuildManager();
    const res = await bm.validateProjectBuild(makeFakeSession(dir), dir);
    expect(res.passed).toBe(false);
    expect(res.staticChecks.find((c) => c.name === 'local-assets-and-links')?.passed).toBe(false);
  });

  it('7. rejects fake console.log and echo build scripts', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'index.html'), VALID_HTML);
    await fs.writeFile(path.join(dir, 'styles.css'), VALID_CSS);
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { build: 'node -e "console.log(\'Built\')"' } })
    );
    const bm = makeBuildManager();
    const res = await bm.validateProjectBuild(makeFakeSession(dir), dir);
    expect(res.isFakeBuild).toBe(true);
    expect(res.passed).toBe(false);
  });

  it('8. validates a genuine static HTML/CSS/JS project cleanly', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'index.html'), VALID_HTML);
    await fs.writeFile(path.join(dir, 'styles.css'), VALID_CSS);
    await fs.writeFile(path.join(dir, 'menu.html'), VALID_HTML);
    await fs.writeFile(path.join(dir, 'app.js'), 'console.log("ready");');
    const bm = makeBuildManager();
    const res = await bm.validateProjectBuild(makeFakeSession(dir), dir);
    expect(res.projectType).toBe('static_html');
    expect(res.passed).toBe(true);
    expect(res.errors).toHaveLength(0);
  });

  it('9. fails framework build when dependencies are missing or build exits non-zero', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        dependencies: { vite: '^5.0.0' },
        scripts: { build: 'vite build' },
      })
    );
    const bm = makeBuildManager(async () => ({
      exitCode: 1,
      stdout: '',
      stderr: 'vite: not found',
      durationMs: 10,
      timedOut: false,
    }));
    const res = await bm.validateProjectBuild(makeFakeSession(dir), dir);
    expect(res.projectType).toBe('framework');
    expect(res.missingDependencies).toContain('vite');
    expect(res.passed).toBe(false);
  });

  it('10. Playwright QA fails on HTTP 500 or empty body rendering failure', async () => {
    const url = await startTempServer((_req, res) => {
      res.writeHead(500, { 'Content-Type': 'text/html' });
      res.end('');
    });
    const browser = new PlaywrightBrowserController(await makeTempDir('shots-'));
    try {
      const qa = await browser.runFullBrowserQA(url);
      expect(qa.executionMode).toBe('real_browser');
      expect(qa.status).toBe('failed');
      expect(qa.failedAssertions?.length).toBeGreaterThan(0);
    } finally {
      await browser.close();
    }
  });

  it('11. Playwright QA catches runtime JS console/page errors', async () => {
    const url = await startTempServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html lang="en"><head><title>Err</title></head><body><header><nav><a href="/">Home</a></nav></header><main><h1>Hi</h1></main><footer>F</footer><script>throw new Error('boom-runtime');</script></body></html>`);
    });
    const browser = new PlaywrightBrowserController(await makeTempDir('shots-'));
    try {
      const qa = await browser.runFullBrowserQA(url);
      expect(qa.status).toBe('failed');
      expect(qa.consoleErrors?.some((e) => e.includes('boom-runtime'))).toBe(true);
    } finally {
      await browser.close();
    }
  });

  it('12. Playwright QA catches responsive horizontal overflow at 375px', async () => {
    const url = await startTempServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Wide</title></head><body><header><nav><a href="/">Home</a></nav></header><main><div style="width:900px">Too wide</div></main><footer>F</footer></body></html>`);
    });
    const browser = new PlaywrightBrowserController(await makeTempDir('shots-'));
    try {
      const qa = await browser.runFullBrowserQA(url);
      expect(qa.status).toBe('failed');
      expect(qa.viewportsTested?.find((v) => v.width === 375)?.hasHorizontalOverflow).toBe(true);
    } finally {
      await browser.close();
    }
  });

  it('13. Playwright + axe-core catches accessibility violations (missing alt & lang)', async () => {
    const url = await startTempServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><head><title>A11y</title></head><body><nav><a href="/">Home</a></nav><main><h1>Hi</h1><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" /></main></body></html>`);
    });
    const browser = new PlaywrightBrowserController(await makeTempDir('shots-'));
    try {
      const qa = await browser.runFullBrowserQA(url);
      expect(qa.status).toBe('failed');
      expect(qa.accessibilityResults?.engine).toBe('axe-core');
      expect(qa.accessibilityResults?.violationCount).toBeGreaterThan(0);
    } finally {
      await browser.close();
    }
  });

  it('14-17. Workflow repair loop succeeds when fixed, or rejects with preserved artifacts when maxRepairAttempts exceeded', async () => {
    // 14: Repair succeeds on attempt 2
    const ws1 = await makeTempDir('ws-repair-pass-');
    const storageDir1 = await makeTempDir('art-repair-pass-');
    const repo1 = new InMemoryAakaarRepository();
    const proj1 = await repo1.createProject({
      name: 'Repair Pass',
      businessSpec: {
        businessName: 'Repair Pass',
        industry: 'Bakery',
        description: 'Test',
        targetAudience: 'All',
        brandTone: 'Warm',
        productsOrServices: [{ name: 'Bread', description: 'Loaf' }],
      },
    });
    const gen1 = await repo1.createGeneration({ projectId: proj1.id, maxRepairAttempts: 2 });

    const singlePageSpec: DesignSpecification = {
      ...BASE_SPEC,
      pageStructure: [BASE_SPEC.pageStructure[0]!],
    };

    const provider1: SandboxProvider = {
      name: 'local-test',
      createSandbox: async () => makeFakeSession(ws1),
      execCommand: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', durationMs: 2, timedOut: false }),
      destroySandbox: async () => {},
    };
    const sm1 = new SandboxManager(provider1);
    const registry1 = createDefaultToolRegistry();
    let bStep1 = 0;
    let oStep1 = 0;
    const runner1 = new GenerationWorkflowRunner({
      repository: repo1,
      toolRegistry: registry1,
      sandboxManager: sm1,
      storage: new FilesystemObjectStorageAdapter(storageDir1),
      models: {
        orchestrator: new MockLanguageModelV1({
          doGenerate: async () => {
            oStep1++;
            const d =
              oStep1 === 1
                ? { decision: 'delegate', agent: 'designer', task: 'Design', reason: 'Need spec' }
                : oStep1 === 2
                  ? { decision: 'delegate', agent: 'builder', task: 'Build', reason: 'Need build' }
                  : oStep1 === 3
                    ? { decision: 'delegate', agent: 'qa', task: 'QA', reason: 'Need QA' }
                    : { decision: 'complete', reason: 'Done' };
            return { rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify(d) };
          },
        }),
        designer: new MockLanguageModelV1({
          doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify(singlePageSpec) }),
        }),
        builder: new MockLanguageModelV1({
          doGenerate: async () => {
            bStep1++;
            const singlePageHtml = VALID_HTML
              .replace('<a href="/menu">Menu</a>', '<a href="#visit">Visit</a>')
              .replace('<h1>Hero</h1>', '<h1>Hero Bread</h1>');
            if (bStep1 === 1) {
              // First attempt omits styles.css -> fails compliance
              await fs.writeFile(path.join(ws1, 'index.html'), singlePageHtml);
            } else {
              // Repair attempt writes styles.css -> passes compliance & build
              await fs.writeFile(path.join(ws1, 'styles.css'), VALID_CSS);
              await fs.writeFile(path.join(ws1, 'index.html'), singlePageHtml);
            }
            return {
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 1, completionTokens: 1 },
              text: JSON.stringify({
                filesCreated: ['index.html'],
                filesModified: [],
                dependenciesAdded: [],
                buildResult: { success: true, exitCode: 0, summary: 'Built' },
                errorsEncountered: [],
                remainingWork: [],
              }),
            };
          },
        }),
        qa: new MockLanguageModelV1({
          doGenerate: async () => ({
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'stop',
            usage: { promptTokens: 1, completionTokens: 1 },
            text: JSON.stringify({ status: 'passed', summary: 'Passed', issues: [], checksRun: ['smoke'] }),
          }),
        }),
      },
    });
    const final1 = await runner1.run({ generationId: gen1.id, projectId: proj1.id });
    expect(final1.status).toBe('completed');
    expect(final1.executionStatus).toBe('completed');
    expect(final1.validationStatus).toBe('passed');
    expect(final1.repairAttempts).toBe(1);

    // 15-17: Repair fails after maxRepairAttempts (2) -> executionStatus completed, validationStatus failed, artifacts preserved
    const ws2 = await makeTempDir('ws-repair-fail-');
    const storageDir2 = await makeTempDir('art-repair-fail-');
    const repo2 = new InMemoryAakaarRepository();
    const proj2 = await repo2.createProject({
      name: 'Repair Fail',
      businessSpec: proj1.businessSpec,
    });
    const gen2 = await repo2.createGeneration({ projectId: proj2.id, maxRepairAttempts: 2 });
    const provider2: SandboxProvider = {
      name: 'local-test',
      createSandbox: async () => makeFakeSession(ws2),
      execCommand: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', durationMs: 2, timedOut: false }),
      destroySandbox: async () => {},
    };
    let oStep2 = 0;
    const runner2 = new GenerationWorkflowRunner({
      repository: repo2,
      toolRegistry: createDefaultToolRegistry(),
      sandboxManager: new SandboxManager(provider2),
      storage: new FilesystemObjectStorageAdapter(storageDir2),
      models: {
        orchestrator: new MockLanguageModelV1({
          doGenerate: async () => {
            oStep2++;
            const d =
              oStep2 === 1
                ? { decision: 'delegate', agent: 'designer', task: 'Design', reason: 'Need spec' }
                : oStep2 === 2
                  ? { decision: 'delegate', agent: 'builder', task: 'Build', reason: 'Need build' }
                  : oStep2 === 3
                    ? { decision: 'delegate', agent: 'qa', task: 'QA', reason: 'Need QA' }
                    : { decision: 'complete', reason: 'Done' };
            return { rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify(d) };
          },
        }),
        designer: new MockLanguageModelV1({
          doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: JSON.stringify(singlePageSpec) }),
        }),
        builder: new MockLanguageModelV1({
          doGenerate: async () => {
            oStep2++;
            // Still broken on each attempt, but modifies the file so it's not a no-op
            await fs.writeFile(path.join(ws2, 'index.html'), `<!doctype html><html lang="en"><head><title>Bad</title></head><body><p>Stub ${oStep2}</p></body></html>`);
            return {
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 1, completionTokens: 1 },
              text: JSON.stringify({
                filesCreated: ['index.html'],
                filesModified: [],
                dependenciesAdded: [],
                buildResult: { success: true, exitCode: 0, summary: 'Stub' },
                errorsEncountered: [],
                remainingWork: [],
              }),
            };
          },
        }),
        qa: new MockLanguageModelV1({
          doGenerate: async () => ({
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'stop',
            usage: { promptTokens: 1, completionTokens: 1 },
            text: JSON.stringify({ status: 'passed', summary: 'Mocked pass', issues: [], checksRun: ['smoke'] }),
          }),
        }),
      },
    });
    const final2 = await runner2.run({ generationId: gen2.id, projectId: proj2.id });
    expect(final2.status).toBe('failed');
    expect(final2.executionStatus).toBe('completed');
    expect(final2.validationStatus).toBe('failed');
    expect(final2.repairAttempts).toBe(2);
    const persisted = await repo2.listFileArtifacts(gen2.id);
    expect(persisted.some((a) => a.path === 'metadata/design-compliance-report.json')).toBe(true);
    expect(persisted.some((a) => a.path === 'metadata/build-validation-report.json')).toBe(true);
  });

  it('18. validates a non-bakery Law Firm fixture across compliance, build, and Playwright + axe-core QA', async () => {
    const dir = await makeTempDir('law-firm-');
    const lawSpec: DesignSpecification = {
      version: 1,
      designDirection: 'Authoritative navy and gold legal editorial',
      brandInterpretation: 'Trust and clarity',
      colorTokens: {
        primary: '#0F2942',
        secondary: '#1E4E79',
        accent: '#C59B27',
        background: '#F8FAFC',
        surface: '#FFFFFF',
        textPrimary: '#0F172A',
        textSecondary: '#475569',
      },
      typography: {
        headingFont: 'Merriweather, serif',
        bodyFont: 'Inter, sans-serif',
        scale: { h1: '2.5rem', body: '1rem' },
      },
      spacingSystem: { unit: '8px', sectionPadding: '64px 24px', containerMaxWidth: '1120px' },
      pageStructure: [
        {
          route: '/',
          title: 'Vanguard Legal LLP',
          sections: [
            { name: 'Hero', purpose: 'Firm overview', contentSummary: 'Corporate & IP Counsel' },
            { name: 'Practice Areas', purpose: 'Services', contentSummary: 'Litigation, IP, M&A' },
            { name: 'Consultation', purpose: 'Intake', contentSummary: 'Contact form' },
          ],
        },
      ],
      componentSpecifications: [
        { name: 'AttorneyCard', purpose: 'Partner bio', props: ['name'], behavior: 'Static' },
      ],
      responsiveRules: ['Single column below 768px'],
      interactionRequirements: ['Consultation form submission'],
      accessibilityRequirements: ['Semantic landmarks'],
      sourceReferences: [],
      assumptions: [],
    };
    const lawCss = `:root{--p:#0F2942;--s:#1E4E79;--a:#C59B27;--bg:#F8FAFC;--sf:#FFFFFF;--tp:#0F172A;--ts:#475569}body{font-family:Inter,sans-serif;background:var(--bg);color:var(--tp);margin:0}h1,h2{font-family:Merriweather,serif}:focus-visible{outline:2px solid var(--a)}@media(max-width:768px){section{padding:24px 16px}}`;
    const lawHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Vanguard Legal LLP</title><link rel="stylesheet" href="/styles.css"/></head><body><header><nav><a href="#hero">Home</a><a href="#practice-areas">Practice Areas</a><a href="#consultation">Consultation</a></nav></header><main><section id="hero"><h1>Vanguard Legal LLP</h1></section><section id="practice-areas"><h2>Practice Areas</h2><article class="attorney-card">Partner</article></section><section id="consultation"><h2>Consultation</h2><form><label for="c-name">Name</label><input id="c-name" type="text" required/><button type="submit">Request</button></form></section></main><footer><p>Vanguard Legal LLP</p></footer></body></html>`;
    await fs.writeFile(path.join(dir, 'styles.css'), lawCss);
    await fs.writeFile(path.join(dir, 'index.html'), lawHtml);

    const compliance = await validateDesignCompliance(dir, lawSpec);
    expect(compliance.overallStatus).toBe('passed');

    const bm = makeBuildManager();
    const buildVal = await bm.validateProjectBuild(makeFakeSession(dir), dir);
    expect(buildVal.passed).toBe(true);

    const url = await startTempServer((req, res) => {
      if (req.url === '/styles.css') {
        res.writeHead(200, { 'Content-Type': 'text/css' });
        res.end(lawCss);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(lawHtml);
    });
    const browser = new PlaywrightBrowserController(await makeTempDir('law-shots-'));
    try {
      const qa = await browser.runFullBrowserQA(url);
      expect(qa.status).toBe('passed');
      expect(qa.accessibilityResults?.violationCount).toBe(0);
    } finally {
      await browser.close();
    }
  });

  it('19. cross-checks implementationManifest against actual source files', async () => {
    const dir = await makeTempDir();
    await fs.writeFile(path.join(dir, 'styles.css'), VALID_CSS);
    await fs.writeFile(path.join(dir, 'index.html'), VALID_HTML);
    const report = await validateDesignCompliance(dir, BASE_SPEC, {
      implementationManifest: {
        requiredPages: ['/', '/menu', '/nonexistent'],
        implementedPages: ['/', '/menu', '/nonexistent'],
        requiredSections: ['Hero', 'Visit', 'Menu'],
        implementedSections: ['Hero', 'Visit', 'Menu'],
        requiredComponents: ['MenuCard'],
        implementedComponents: ['MenuCard'],
        requiredInteractions: [],
        implementedInteractions: [],
        designTokensUsed: {},
        outstandingRequirements: [],
      },
    });
    // /menu is linked in VALID_HTML, /nonexistent isn't in pageStructure, so test claiming /menu when /menu is missing from HTML
    const dir2 = await makeTempDir();
    await fs.writeFile(path.join(dir2, 'styles.css'), VALID_CSS);
    await fs.writeFile(
      path.join(dir2, 'index.html'),
      VALID_HTML.replace('<a href="/menu">Menu</a>', '')
    );
    const report2 = await validateDesignCompliance(dir2, BASE_SPEC, {
      implementationManifest: {
        requiredPages: ['/', '/menu'],
        implementedPages: ['/', '/menu'],
        requiredSections: ['Hero', 'Visit', 'Menu'],
        implementedSections: ['Hero', 'Visit', 'Menu'],
        requiredComponents: ['MenuCard'],
        implementedComponents: ['MenuCard'],
        requiredInteractions: [],
        implementedInteractions: [],
        designTokensUsed: {},
        outstandingRequirements: [],
      },
    });
    expect(report.overallStatus).toBe('passed');
    expect(report2.violations.some((v) => v.category === 'manifest_integrity')).toBe(true);
  });
});
