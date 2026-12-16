import * as path from 'node:path';
import { MockLanguageModelV1 } from 'ai/test';
import { FileAakaarRepository, FilesystemObjectStorageAdapter } from '@aakaar/database';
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
                    scripts: { build: 'node -e "console.log(\'Sample Bakery built\')"' },
                  },
                  null,
                  2
                ),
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
  <title>Sample Bakery — Artisan Sourdough & Pastries</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #FBF7F2; color: #2E2520; }
    header, main, footer { max-width: 960px; margin: 0 auto; padding: 24px; }
    h1, h2 { font-family: Georgia, serif; color: #7C3F1D; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
    .card { background: #fff; border: 1px solid #e7dfd6; border-radius: 10px; padding: 16px; }
  </style>
</head>
<body>
  <header>
    <h1>Sample Bakery</h1>
    <p>Slow-fermented sourdough and warm morning pastries.</p>
  </header>
  <main>
    <section aria-labelledby="menu-heading">
      <h2 id="menu-heading">Daily Menu</h2>
      <div class="grid">
        <article class="card"><h3>Country Sourdough — $8.50</h3><p>36-hour naturally leavened loaf.</p></article>
        <article class="card"><h3>Cardamom Morning Bun — $4.75</h3><p>Flaky laminated pastry with freshly ground cardamom.</p></article>
        <article class="card"><h3>Seasonal Galette — $6.00</h3><p>Rustic tart with local orchard fruit.</p></article>
      </div>
    </section>
  </main>
  <footer>
    <p>42 Hearthstone Lane, Portland, OR • Tue-Sun 7:00 AM - 3:00 PM</p>
  </footer>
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
const html = fs.readFileSync('./index.html', 'utf8');
http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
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
          filesCreated: ['package.json', 'index.html', 'server.mjs'],
          filesModified: [],
          dependenciesAdded: [],
          buildResult: { success: true, exitCode: 0, summary: 'Sample Bakery built cleanly.' },
          errorsEncountered: [],
          remainingWork: [],
          previewInfo: { status: 'running', port: 3000 },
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
