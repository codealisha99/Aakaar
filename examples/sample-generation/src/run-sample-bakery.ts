import * as path from 'node:path';
import { MockLanguageModelV1 } from 'ai/test';
import { FileAakaarRepository, FilesystemObjectStorageAdapter, loadRootEnv } from '@aakaar/database';
import { DockerSandboxProvider, SandboxManager } from '@aakaar/sandbox';
import {
  BusinessSpecification,
  ConsoleLogger,
  DesignSpecification,
} from '@aakaar/shared';
import { createDefaultToolRegistry, PlaywrightBrowserController } from '@aakaar/tools';
import { GenerationWorkflowRunner } from '@aakaar/workflow';

const SAMPLE_BAKERY_SPEC: BusinessSpecification = {
  businessName: 'Sample Bakery',
  industry: 'Artisan Bakery & Cafe',
  tagline: 'Slow-fermented sourdough and warm morning pastries.',
  description:
    'A neighborhood artisan bakery crafting daily sourdough loaves, seasonal fruit tarts, and single-origin espresso.',
  targetAudience: 'Local residents, remote workers, and weekend brunch guests.',
  brandTone: 'Warm, tactile, unhurried, and authentic',
  productsOrServices: [
    { name: 'Country Sourdough', description: '36-hour naturally leavened loaf.', price: '$8.50' },
    { name: 'Cardamom Morning Bun', description: 'Flaky laminated pastry with freshly ground cardamom.', price: '$4.75' },
    { name: 'Seasonal Galette', description: 'Rustic tart with local orchard fruit.', price: '$6.00' },
  ],
  pagesRequested: ['home', 'menu', 'visit'],
  contactInfo: {
    email: 'hello@samplebakery.local',
    phone: '(555) 234-5678',
    address: '42 Hearthstone Lane, Portland, OR',
    hours: 'Tue-Sun 7:00 AM - 3:00 PM',
  },
  brandColors: ['#7C3F1D', '#FBF7F2', '#2E2520'],
};

function createSimulatedModels() {
  let orchestratorStep = 0;
  const orchestratorModel = new MockLanguageModelV1({
    doGenerate: async () => {
      orchestratorStep += 1;
      let payload: Record<string, unknown>;
      if (orchestratorStep === 1) {
        payload = {
          decision: 'delegate',
          agent: 'designer',
          task: 'Create DesignSpecification for Sample Bakery',
          reason: 'No DesignSpecification exists yet.',
          expected_output: 'DesignSpecification',
        };
      } else if (orchestratorStep === 2) {
        payload = {
          decision: 'delegate',
          agent: 'builder',
          task: 'Build Sample Bakery website in Docker sandbox and start preview',
          reason: 'DesignSpecification is ready; website needs to be built.',
          expected_output: 'BuilderOutput',
        };
      } else if (orchestratorStep === 3) {
        payload = {
          decision: 'delegate',
          agent: 'qa',
          task: 'Verify Sample Bakery website with Playwright',
          reason: 'Website is built and preview is running.',
          expected_output: 'QAReport',
        };
      } else {
        payload = {
          decision: 'complete',
          reason: 'QA passed all checks for Sample Bakery.',
          summary: 'Sample Bakery website generated, built in Docker, and verified.',
        };
      }
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 120, completionTokens: 60 },
        text: JSON.stringify(payload),
      };
    },
  });

  const designSpec: DesignSpecification = {
    version: 1,
    designDirection: 'Warm editorial bakery aesthetic with high-contrast serif headings and cream paper surfaces.',
    brandInterpretation: 'Highlights craftsmanship, daily bake schedule, and clear menu pricing.',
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
      bodyFont: 'system-ui, -apple-system, sans-serif',
      scale: { h1: '2.75rem', h2: '1.75rem', body: '1rem' },
    },
    spacingSystem: {
      unit: '8px',
      sectionPadding: '64px 24px',
      containerMaxWidth: '1040px',
    },
    pageStructure: [
      {
        route: '/',
        title: 'Sample Bakery — Artisan Sourdough & Pastries',
        sections: [
          { name: 'Hero', purpose: 'Introduce Sample Bakery', contentSummary: 'Tagline, hours, and CTA' },
          { name: 'Menu', purpose: 'Showcase daily bakes', contentSummary: '3 signature items with prices' },
          { name: 'Visit', purpose: 'Share address & contact', contentSummary: '42 Hearthstone Lane & hours' },
        ],
      },
    ],
    componentSpecifications: [
      { name: 'MenuCard', purpose: 'Display bakery item, description, and price', props: ['name', 'description', 'price'], behavior: 'Static card' },
    ],
    responsiveRules: ['Single-column stack below 768px', 'No horizontal overflow on 375px mobile'],
    interactionRequirements: ['Accessible skip/anchor navigation to menu and visit sections'],
    accessibilityRequirements: ['Semantic landmarks (header, main, footer)', 'WCAG AA contrast'],
    sourceReferences: ['SAMPLE_BAKERY_SPEC'],
    assumptions: [],
  };

  const designerModel = new MockLanguageModelV1({
    doGenerate: async () => ({
      rawCall: { rawPrompt: null, rawSettings: {} },
      finishReason: 'stop',
      usage: { promptTokens: 200, completionTokens: 320 },
      text: JSON.stringify(designSpec),
    }),
  });

  let builderStep = 0;
  const builderModel = new MockLanguageModelV1({
    doGenerate: async () => {
      builderStep += 1;
      if (builderStep === 1) {
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'tool-calls',
          usage: { promptTokens: 250, completionTokens: 180 },
          toolCalls: [
            {
              toolCallType: 'function',
              toolCallId: 'call_pkg',
              toolName: 'write_file',
              args: JSON.stringify({
                path: 'package.json',
                content: JSON.stringify(
                  {
                    name: 'sample-bakery',
                    private: true,
                    type: 'module',
                    scripts: {
                      build: 'node --check server.mjs && node --check app.js',
                    },
                  },
                  null,
                  2
                ),
              }),
            },
            {
              toolCallType: 'function',
              toolCallId: 'call_css',
              toolName: 'write_file',
              args: JSON.stringify({
                path: 'styles.css',
                content: `:root {
  --color-primary: #7C3F1D;
  --color-secondary: #A6633C;
  --color-accent: #D97706;
  --color-bg: #FBF7F2;
  --color-surface: #FFFFFF;
  --color-text: #2E2520;
  --color-text-secondary: #6B5B53;
  --font-heading: Georgia, serif;
  --font-body: system-ui, -apple-system, sans-serif;
  --container-max: 1040px;
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  font-family: var(--font-body);
  background: var(--color-bg);
  color: var(--color-text);
  line-height: 1.6;
}
.skip-link {
  position: absolute;
  left: -9999px;
  top: 0;
  background: var(--color-primary);
  color: var(--color-surface);
  padding: 8px 16px;
  z-index: 100;
}
.skip-link:focus { left: 16px; top: 16px; }
:focus-visible { outline: 3px solid var(--color-accent); outline-offset: 2px; }
.container { max-width: var(--container-max); margin: 0 auto; padding: 0 24px; }
header { border-bottom: 1px solid #e7dfd6; background: var(--color-surface); }
.header-inner { display: flex; justify-content: space-between; align-items: center; padding: 20px 24px; flex-wrap: wrap; gap: 16px; }
.brand { font-family: var(--font-heading); font-size: 1.5rem; font-weight: 700; color: var(--color-primary); text-decoration: none; }
nav ul { list-style: none; margin: 0; padding: 0; display: flex; gap: 20px; }
nav a { color: var(--color-text); text-decoration: none; font-weight: 600; }
nav a:hover { color: var(--color-primary); }
section { padding: 64px 24px; }
h1, h2, h3 { font-family: var(--font-heading); color: var(--color-primary); margin-top: 0; }
h1 { font-size: 2.75rem; line-height: 1.15; }
h2 { font-size: 1.75rem; }
.subtitle { color: var(--color-text-secondary); max-width: 60ch; }
.cta-btn, .filter-btn {
  display: inline-block;
  padding: 10px 18px;
  border-radius: 8px;
  border: 1px solid var(--color-secondary);
  background: var(--color-surface);
  color: var(--color-primary);
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
}
.cta-btn, .filter-btn.active { background: var(--color-primary); color: var(--color-surface); border-color: var(--color-primary); }
.filters { display: flex; gap: 8px; margin-bottom: 24px; flex-wrap: wrap; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
.menu-card { background: var(--color-surface); border: 1px solid #e7dfd6; border-radius: 10px; padding: 20px; }
.menu-card .price { color: var(--color-secondary); font-weight: 700; }
.menu-card[hidden] { display: none; }
form { display: grid; gap: 12px; max-width: 480px; margin-top: 24px; }
label { font-weight: 600; display: block; margin-bottom: 4px; }
input, textarea { width: 100%; padding: 10px 12px; border: 1px solid #d4c6b8; border-radius: 6px; font: inherit; }
footer { border-top: 1px solid #e7dfd6; padding: 32px 24px; color: var(--color-text-secondary); }
@media (max-width: 768px) {
  h1 { font-size: 2rem; }
  section { padding: 40px 16px; }
  .header-inner { flex-direction: column; align-items: flex-start; }
}`,
              }),
            },
            {
              toolCallType: 'function',
              toolCallId: 'call_js',
              toolName: 'write_file',
              args: JSON.stringify({
                path: 'app.js',
                content: `document.addEventListener('DOMContentLoaded', () => {
  const buttons = document.querySelectorAll('.filter-btn');
  const cards = document.querySelectorAll('.menu-card');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      buttons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const category = btn.getAttribute('data-category');
      cards.forEach((card) => {
        if (category === 'all' || card.getAttribute('data-category') === category) {
          card.removeAttribute('hidden');
        } else {
          card.setAttribute('hidden', '');
        }
      });
    });
  });

  const form = document.getElementById('visit-form');
  const statusEl = document.getElementById('form-status');
  if (form && statusEl) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const nameInput = document.getElementById('visitor-name');
      const emailInput = document.getElementById('visitor-email');
      if (!nameInput.value.trim() || !emailInput.value.trim()) {
        statusEl.textContent = 'Please enter your name and email address.';
        return;
      }
      statusEl.textContent = 'Thank you! We received your bakery inquiry.';
      form.reset();
    });
  }
});`,
              }),
            },
            {
              toolCallType: 'function',
              toolCallId: 'call_html',
              toolName: 'write_file',
              args: JSON.stringify({
                path: 'index.html',
                content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Sample Bakery — Artisan Sourdough &amp; Pastries</title>
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <header>
    <div class="container header-inner">
      <a class="brand" href="#hero">Sample Bakery</a>
      <nav aria-label="Primary navigation">
        <ul>
          <li><a href="#hero">Home</a></li>
          <li><a href="#menu">Menu</a></li>
          <li><a href="#visit">Visit</a></li>
        </ul>
      </nav>
    </div>
  </header>
  <main id="main-content">
    <section id="hero" data-section="hero" aria-labelledby="hero-heading">
      <div class="container">
        <h1 id="hero-heading">Slow-Fermented Sourdough &amp; Morning Pastries</h1>
        <p class="subtitle">Small-batch hearth loaves and laminated pastries baked fresh every morning in Portland, OR.</p>
        <a class="cta-btn" href="#menu">Explore Today's Menu</a>
      </div>
    </section>
    <section id="menu" data-section="menu" aria-labelledby="menu-heading">
      <div class="container">
        <h2 id="menu-heading">Menu</h2>
        <div class="filters" role="group" aria-label="Filter menu items">
          <button type="button" class="filter-btn active" data-category="all">All</button>
          <button type="button" class="filter-btn" data-category="bread">Bread</button>
          <button type="button" class="filter-btn" data-category="pastry">Pastry</button>
        </div>
        <div class="grid">
          <article class="menu-card" data-category="bread">
            <h3>Country Sourdough</h3>
            <p class="price">$8.50</p>
            <p>36-hour naturally leavened loaf with blistered crust.</p>
          </article>
          <article class="menu-card" data-category="pastry">
            <h3>Cardamom Morning Bun</h3>
            <p class="price">$4.75</p>
            <p>Flaky laminated pastry with freshly ground cardamom.</p>
          </article>
          <article class="menu-card" data-category="pastry">
            <h3>Seasonal Galette</h3>
            <p class="price">$6.00</p>
            <p>Rustic tart with local orchard fruit.</p>
          </article>
        </div>
      </div>
    </section>
    <section id="visit" data-section="visit" aria-labelledby="visit-heading">
      <div class="container">
        <h2 id="visit-heading">Visit</h2>
        <p>42 Hearthstone Lane, Portland, OR • Tue–Sun 7:00 AM – 3:00 PM</p>
        <form id="visit-form" novalidate>
          <div>
            <label for="visitor-name">Name</label>
            <input id="visitor-name" name="name" type="text" required />
          </div>
          <div>
            <label for="visitor-email">Email</label>
            <input id="visitor-email" name="email" type="email" required />
          </div>
          <div>
            <label for="visitor-message">Pre-order or Question</label>
            <textarea id="visitor-message" name="message" rows="3"></textarea>
          </div>
          <button type="submit" class="cta-btn">Send Inquiry</button>
          <p id="form-status" role="status" aria-live="polite"></p>
        </form>
      </div>
    </section>
  </main>
  <footer>
    <div class="container">
      <p>Sample Bakery • 42 Hearthstone Lane, Portland, OR • Tue-Sun 7:00 AM - 3:00 PM</p>
    </div>
  </footer>
  <script src="/app.js" defer></script>
</body>
</html>`,
              }),
            },
            {
              toolCallType: 'function',
              toolCallId: 'call_srv',
              toolName: 'write_file',
              args: JSON.stringify({
                path: 'server.mjs',
                content: `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};
http.createServer((req, res) => {
  const reqPath = (req.url || '/').split('?')[0];
  const filePath = reqPath === '/' ? './index.html' : '.' + reqPath;
  const ext = path.extname(filePath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(fs.readFileSync(filePath));
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}).listen(3000, '0.0.0.0', () => console.log('Preview listening on 3000'));`,
              }),
            },
          ],
        };
      }
      if (builderStep === 2) {
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'tool-calls',
          usage: { promptTokens: 150, completionTokens: 60 },
          toolCalls: [
            { toolCallType: 'function', toolCallId: 'call_build', toolName: 'run_build', args: '{}' },
            { toolCallType: 'function', toolCallId: 'call_prev', toolName: 'publish_preview', args: '{}' },
          ],
        };
      }
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 120, completionTokens: 90 },
        text: JSON.stringify({
          filesCreated: ['package.json', 'styles.css', 'app.js', 'index.html', 'server.mjs'],
          filesModified: [],
          dependenciesAdded: [],
          buildResult: { success: true, exitCode: 0, summary: 'Sample Bakery built and syntax-verified cleanly.' },
          errorsEncountered: [],
          remainingWork: [],
          previewInfo: { status: 'running', port: 3000 },
          implementationManifest: {
            requiredPages: ['/'],
            implementedPages: ['/'],
            requiredSections: ['Hero', 'Menu', 'Visit'],
            implementedSections: ['Hero', 'Menu', 'Visit'],
            requiredComponents: ['MenuCard'],
            implementedComponents: ['MenuCard'],
            requiredInteractions: ['Accessible skip/anchor navigation to menu and visit sections'],
            implementedInteractions: ['Accessible skip/anchor navigation to menu and visit sections'],
            designTokensUsed: designSpec.colorTokens,
            outstandingRequirements: [],
          },
        }),
      };
    },
  });

  let qaStep = 0;
  const qaModel = new MockLanguageModelV1({
    doGenerate: async () => {
      qaStep += 1;
      if (qaStep === 1) {
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'tool-calls',
          usage: { promptTokens: 140, completionTokens: 50 },
          toolCalls: [
            { toolCallType: 'function', toolCallId: 'call_inspect', toolName: 'inspect_preview', args: '{}' },
          ],
        };
      }
      return {
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 140, completionTokens: 90 },
        text: JSON.stringify({
          status: 'passed',
          summary: 'Mocked QA conclusion: Sample Bakery preview inspected and passed.',
          issues: [],
          checksRun: ['inspect_preview'],
        }),
      };
    },
  });

  return { orchestrator: orchestratorModel, designer: designerModel, builder: builderModel, qa: qaModel };
}

async function checkPreviewReachable(url?: string): Promise<boolean> {
  if (!url) return false;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(800) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  loadRootEnv();
  const retainSandbox =
    process.argv.includes('--retain-sandbox') || process.env.AAKAAR_RETAIN_SANDBOX === 'true';

  const logger = new ConsoleLogger('SampleBakery');
  logger.warn(
    '[SIMULATION MODE — Deterministic Mocked LLM] Using MockLanguageModelV1 for agent responses while executing real tools, artifact persistence, and Docker sandbox.'
  );

  const dockerProvider = new DockerSandboxProvider();
  try {
    await dockerProvider.checkAvailability();
  } catch (err) {
    console.error('\nDocker is required to run the Sample Bakery sandbox:');
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const repository = new FileAakaarRepository();
  const storage = new FilesystemObjectStorageAdapter();
  const sandboxManager = new SandboxManager(dockerProvider, logger);
  const browserController = new PlaywrightBrowserController();
  const toolRegistry = createDefaultToolRegistry(logger);

  const project = await repository.createProject({
    name: 'Sample Bakery',
    businessSpec: SAMPLE_BAKERY_SPEC,
  });
  const generation = await repository.createGeneration({ projectId: project.id });

  const workflow = new GenerationWorkflowRunner({
    repository,
    toolRegistry,
    sandboxManager,
    browserController,
    storage,
    models: createSimulatedModels(),
    logger,
  });

  try {
    const finalGen = await workflow.run({
      generationId: generation.id,
      projectId: project.id,
      goal: 'Generate, build, and QA-verify the Sample Bakery website.',
      retainSandboxOnSuccess: retainSandbox,
    });

    const agentRuns = await repository.listAgentRuns(generation.id);
    const toolInvocations = await repository.listToolInvocations(generation.id);
    const artifacts = await repository.listFileArtifacts(generation.id);
    const sandboxSession = await repository.getSandboxSession(generation.id);
    const previewActive = await checkPreviewReachable(finalGen.previewUrl);

    console.log('\n=== Sample Bakery Generation Inspection Summary ===');
    console.log('Generation ID:', finalGen.id);
    console.log('Execution Mode: SIMULATION (Deterministic Mocked LLM — agents did not reason independently)');
    console.log('Final Status:', finalGen.status);
    console.log('Agent Runs:');
    for (const run of agentRuns) {
      console.log(`  - [${run.agentRole}] status=${run.status} (${run.durationMs ?? 0}ms): ${run.decisionSummary ?? ''}`);
    }
    console.log(`Tool Invocations (${toolInvocations.length}):`);
    for (const inv of toolInvocations) {
      console.log(`  - [${inv.agentRole}] ${inv.toolName} -> ${inv.status} (${inv.durationMs}ms)`);
    }
    console.log('Artifact Directory:', path.join(storage.rootDir, 'generations', finalGen.id));
    console.log(`Persisted Artifacts (${artifacts.length}):`, artifacts.map((a) => a.path).join(', '));
    console.log('Sandbox ID:', sandboxSession?.id ?? 'N/A', `(status: ${sandboxSession?.status ?? 'unknown'})`);
    console.log('Preview URL:', finalGen.previewUrl ?? 'N/A', `(active: ${previewActive ? 'YES' : 'NO'})`);
    console.log(`Studio Inspector: http://localhost:3000/generations/${finalGen.id}`);
    if (retainSandbox) {
      console.log(`Sandbox retained for inspection. Clean up later with: pnpm sandbox:cleanup ${finalGen.id}`);
    }
  } finally {
    await browserController.close();
  }
}

main().catch((err) => {
  console.error('Sample Bakery generation failed:', err);
  process.exit(1);
});
