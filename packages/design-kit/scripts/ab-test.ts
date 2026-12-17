/**
 * Before/after comparison: the same businesses through the Designer and Builder prompts
 * without the design kit (the prompts as they were) and with it, on the same model.
 *
 *   OPENROUTER_API_KEY=... npx tsx scripts/ab-test.ts --out <dir> [--model <id>] [--only bakery]
 *
 * Tool calls are replaced by a single JSON "files" answer so no sandbox is needed; kit
 * files are seeded the way the workflow seeds them. Each site is served locally and
 * screenshotted at 1440px and 390px.
 */
import { createServer, type Server } from 'node:http';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { BuilderAgent, DesignerAgent, type DesignerInput } from '../../agents/src/index.js';
import { createOpenRouterClient } from '../../ai/src/index.js';
import type { BusinessSpecification, DesignSpecification } from '../../shared/src/index.js';
import { ToolRegistry } from '../../tools/src/index.js';
import { applySpecColors, getPreset, kitSiteFiles } from '../src/index.js';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: '.ab-test' },
    model: { type: 'string', default: process.env.AAKAAR_DEFAULT_MODEL ?? 'deepseek/deepseek-v4.1-flash-1214' },
    only: { type: 'string' },
    /** Re-screenshot existing output without calling the model. */
    reshoot: { type: 'boolean', default: false },
  },
});

const BUSINESSES: Record<string, BusinessSpecification> = {
  bakery: {
    businessName: 'Hearthstone Bakery',
    industry: 'Artisan Bakery & Cafe',
    tagline: 'Slow-fermented sourdough and warm morning pastries.',
    description: 'A neighbourhood artisan bakery crafting daily sourdough loaves, seasonal fruit tarts, and single-origin espresso.',
    targetAudience: 'Local residents, remote workers, and weekend brunch guests.',
    brandTone: 'Warm, tactile, unhurried, and authentic',
    productsOrServices: [
      { name: 'Country Sourdough', description: '36-hour naturally leavened loaf.', price: '$8.50' },
      { name: 'Cardamom Morning Bun', description: 'Flaky laminated pastry with freshly ground cardamom.', price: '$4.75' },
      { name: 'Seasonal Galette', description: 'Rustic tart with local orchard fruit.', price: '$6.00' },
    ],
    pagesRequested: ['home'],
    contactInfo: { email: 'hello@hearthstone.example', phone: '(555) 234-5678', address: '42 Hearthstone Lane, Portland, OR', hours: 'Tue-Sun 7:00 AM - 3:00 PM' },
    brandColors: [],
  } as unknown as BusinessSpecification,
  physio: {
    businessName: 'Northline Physiotherapy',
    industry: 'Physiotherapy clinic',
    tagline: 'Move without pain again.',
    description: 'A small team of physiotherapists treating sports injuries, back pain and post-surgery rehab, with same-week appointments.',
    targetAudience: 'Active adults 25-60, runners, office workers with back pain, people recovering from surgery.',
    brandTone: 'Calm, expert, reassuring, plain-spoken',
    productsOrServices: [
      { name: 'Initial assessment', description: '60-minute assessment and treatment plan.', price: '$95' },
      { name: 'Follow-up session', description: '40-minute hands-on treatment and exercise review.', price: '$70' },
      { name: 'Sports massage', description: '45-minute deep tissue session.', price: '$65' },
    ],
    pagesRequested: ['home'],
    contactInfo: { email: 'care@northline.example', phone: '(555) 410-2200', address: '18 Harbour Street, Leeds', hours: 'Mon-Fri 7:30 AM - 7:00 PM, Sat 9:00 AM - 1:00 PM' },
    brandColors: [],
  } as unknown as BusinessSpecification,
};

const KIT_LINE = /DESIGN KIT|preset|kitVariant|signature moves|kit-art/i;

/** The prompts exactly as they were before the kit: drop the kit-only lines and menus. */
function baselineSystem(system: string): string {
  return system.split('\n').filter((line) => !KIT_LINE.test(line)).join('\n');
}
function baselineDesignerPrompt(prompt: string): string {
  const cut = prompt.indexOf('\nSTYLE PRESET MENU');
  const head = cut === -1 ? prompt : prompt.slice(0, cut);
  const tail = prompt.slice(prompt.lastIndexOf('\nDesign a complete'));
  return `${head.replace(/\nNo photos were supplied[^\n]*/, '')}\n${tail}`;
}

const HARNESS_BUILDER_NOTE = [
  '',
  'EVALUATION MODE: tools are unavailable. Instead of calling write_file/run_build/publish_preview, answer with ONE JSON object:',
  '{"files":[{"path":"index.html","content":"..."},{"path":"styles.css","content":"..."}, ...]} containing every file you would write for the home page (index.html plus your own css/js). Do not include server.mjs or package.json. Files already in the workspace (kit/*, assets/art/*) must not be repeated.',
].join('\n');

async function chat(system: string, user: string, maxTokens: number): Promise<string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error('OPENROUTER_API_KEY is not set.');
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Aakaar design-kit eval' },
    body: JSON.stringify({
      model: values.model,
      max_tokens: maxTokens,
      temperature: 0.4,
      response_format: { type: 'json_object' },
      reasoning: { effort: 'low' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { cost?: number } };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error(`Empty completion: ${JSON.stringify(data).slice(0, 400)}`);
  process.stdout.write(`    usage: ${JSON.stringify(data.usage ?? {})}\n`);
  return content;
}

function parseJson<T>(text: string): T {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return JSON.parse(text.slice(start, end + 1)) as T;
}

/** The real designer agent, minus the kit-only instructions and menus. */
class BaselineDesigner extends DesignerAgent {
  constructor() {
    super();
    (this as { systemInstructions: string }).systemInstructions = baselineSystem(this.systemInstructions);
  }
  protected override buildUserPrompt(input: DesignerInput): string {
    return baselineDesignerPrompt(super.buildUserPrompt(input));
  }
}

/** Runs the designer through the production path: structured output against the spec schema. */
async function design(business: BusinessSpecification, withKit: boolean): Promise<DesignSpecification> {
  const agent = withKit ? new DesignerAgent() : new BaselineDesigner();
  const result = await agent.execute(
    { generationId: 'eval', projectId: 'eval', taskDescription: 'Create DesignSpecification for the home page only', businessSpec: business, availableAssets: [] },
    {
      modelProvider: createOpenRouterClient(),
      modelConfigOverrides: { modelId: values.model },
      // Designer needs no tools here; the src/dist class split is type-only.
      toolRegistry: new ToolRegistry() as never,
      toolContext: { generationId: 'eval', projectId: 'eval' },
    }
  );
  process.stdout.write(`    designer usage: ${JSON.stringify(result.metadata.usage ?? {})}\n`);
  return result.output;
}

async function build(business: BusinessSpecification, spec: DesignSpecification, dir: string, withKit: boolean): Promise<void> {
  const agent = new BuilderAgent();
  const input = { generationId: 'eval', projectId: 'eval', taskDescription: 'Build the home page', businessSpec: business, designSpec: spec };
  const prompt = (agent as unknown as { buildUserPrompt(i: typeof input): string }).buildUserPrompt(input);
  const system = withKit ? agent.systemInstructions : baselineSystem(agent.systemInstructions);
  const preset = withKit && spec.stylePresetId ? getPreset(spec.stylePresetId) : undefined;
  if (preset) {
    const files = kitSiteFiles(applySpecColors(preset, spec.colorTokens), {
      sectionIds: spec.pageStructure.flatMap((p) => p.sections.map((s) => s.kitVariant ?? '')),
      extraVariables: { '--k-secondary': spec.colorTokens.secondary },
    });
    for (const [file, content] of Object.entries(files)) writeOut(dir, file, content);
  }
  const answer = parseJson<{ files: { path: string; content: string }[] }>(await chat(system, prompt + HARNESS_BUILDER_NOTE, 32000));
  for (const file of answer.files ?? []) writeOut(dir, file.path, file.content);
}

function writeOut(dir: string, file: string, content: string): void {
  const target = path.resolve(dir, file.replace(/^\/+/, ''));
  if (!target.startsWith(path.resolve(dir))) throw new Error(`Refusing to write outside ${dir}: ${file}`);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

function serve(dir: string): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    const file = path.resolve(dir, `.${urlPath.endsWith('/') ? `${urlPath}index.html` : urlPath}`);
    if (!file.startsWith(path.resolve(dir)) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, () => {
    const address = server.address();
    resolve({ server, url: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/` });
  }));
}

async function screenshot(dir: string, outBase: string): Promise<void> {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(process.env.KIT_CHROME ? { executablePath: process.env.KIT_CHROME } : {});
  const { server, url } = await serve(dir);
  try {
    for (const [suffix, width] of [['desktop', 1440], ['mobile', 390]] as const) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.goto(url, { waitUntil: 'networkidle' });
      // Scroll the whole page first: generated sites hide content until their own
      // IntersectionObserver reveals it, which a full-page capture never triggers.
      await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += 400) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 120));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${outBase}.${suffix}.png`, fullPage: true });
      await page.close();
    }
  } finally {
    server.close();
    await browser.close();
  }
}

async function main(): Promise<void> {
  const out = path.resolve(values.out ?? '.ab-test');
  const names = values.only ? values.only.split(',') : Object.keys(BUSINESSES);
  process.stdout.write(`model: ${values.model}\n`);
  for (const name of names) {
    const business = BUSINESSES[name];
    if (!business) throw new Error(`Unknown business ${name}`);
    for (const withKit of [false, true]) {
      const label = `${name}-${withKit ? 'kit' : 'baseline'}`;
      const dir = path.join(out, label);
      if (values.reshoot) {
        await screenshot(dir, path.join(out, label));
        process.stdout.write(`${label}: re-shot\n`);
        continue;
      }
      process.stdout.write(`${label}: designing\n`);
      const spec = await design(business, withKit);
      writeOut(dir, 'design-spec.json', JSON.stringify(spec, null, 2));
      process.stdout.write(`${label}: building (preset ${spec.stylePresetId ?? 'none'})\n`);
      await build(business, spec, dir, withKit);
      await screenshot(dir, path.join(out, label));
      process.stdout.write(`${label}: done\n`);
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
