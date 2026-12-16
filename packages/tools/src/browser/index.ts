import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { chromium, type Browser, type Page } from 'playwright';
import { z } from 'zod';
import { QAReportSchema } from '@aakaar/shared';
import { BrowserController, ToolExecutionContext, ToolRegistry } from '../registry/index.js';

export class PlaywrightBrowserController implements BrowserController {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private readonly consoleLogs: Array<{ type: string; text: string }> = [];

  constructor(private readonly screenshotDir = path.join(process.cwd(), 'tmp', 'qa-screenshots')) {}

  private async ensurePage(): Promise<Page> {
    if (!this.browser) {
      this.browser = await chromium.launch({ headless: true });
    }
    if (!this.page) {
      const context = await this.browser.newContext({ viewport: { width: 1280, height: 800 } });
      this.page = await context.newPage();
      this.page.on('console', (msg) => {
        this.consoleLogs.push({ type: msg.type(), text: msg.text() });
      });
      this.page.on('pageerror', (err) => {
        this.consoleLogs.push({ type: 'pageerror', text: err.message });
      });
    }
    return this.page;
  }

  async open(url?: string): Promise<{ status: string; url?: string }> {
    const page = await this.ensurePage();
    if (url) {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 });
    }
    return { status: 'open', url: page.url() || url };
  }

  async navigate(url: string): Promise<{ url: string; title: string; statusCode: number | null }> {
    const page = await this.ensurePage();
    const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 15_000 });
    return {
      url: page.url(),
      title: await page.title(),
      statusCode: response ? response.status() : null,
    };
  }

  async screenshot(name = `screenshot-${Date.now()}.png`): Promise<{ path: string; width: number; height: number }> {
    const page = await this.ensurePage();
    await fs.mkdir(this.screenshotDir, { recursive: true });
    const safeName = path.basename(name);
    const outPath = path.join(this.screenshotDir, safeName);
    await page.screenshot({ path: outPath, fullPage: true });
    const viewport = page.viewportSize() ?? { width: 1280, height: 800 };
    return { path: outPath, width: viewport.width, height: viewport.height };
  }

  async getConsoleLogs(): Promise<Array<{ type: string; text: string }>> {
    return [...this.consoleLogs];
  }

  async inspectPage() {
    const page = await this.ensurePage();
    return page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3')).map(
        (el) => el.textContent?.trim() ?? ''
      );
      const imgs = Array.from(document.querySelectorAll('img'));
      const brokenImages = imgs.filter((img) => !img.complete || img.naturalWidth === 0).length;
      return {
        url: window.location.href,
        title: document.title,
        headings,
        linkCount: document.querySelectorAll('a').length,
        formCount: document.querySelectorAll('form').length,
        buttonCount: document.querySelectorAll('button').length,
        imageCount: imgs.length,
        brokenImages,
        bodyTextLength: document.body?.innerText?.trim().length ?? 0,
      };
    });
  }

  async checkResponsiveViewport(width: number, height: number) {
    const page = await this.ensurePage();
    await page.setViewportSize({ width, height });
    return page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      hasHorizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
  }

  async runSmokeTest(url: string) {
    const checks: Array<{ name: string; passed: boolean; detail?: string }> = [];
    try {
      const nav = await this.navigate(url);
      checks.push({
        name: 'http_response_ok',
        passed: nav.statusCode !== null && nav.statusCode >= 200 && nav.statusCode < 400,
        detail: `Status: ${nav.statusCode}`,
      });

      const pageInfo = await this.inspectPage();
      checks.push({
        name: 'has_title',
        passed: pageInfo.title.trim().length > 0,
        detail: `Title: "${pageInfo.title}"`,
      });
      checks.push({
        name: 'has_content',
        passed: pageInfo.bodyTextLength > 20,
        detail: `Body text length: ${pageInfo.bodyTextLength}`,
      });
      checks.push({
        name: 'no_broken_images',
        passed: pageInfo.brokenImages === 0,
        detail: `Broken images: ${pageInfo.brokenImages}`,
      });

      const mobile = await this.checkResponsiveViewport(375, 812);
      checks.push({
        name: 'mobile_no_horizontal_overflow',
        passed: !mobile.hasHorizontalOverflow,
        detail: `scrollWidth=${mobile.scrollWidth}, clientWidth=${mobile.clientWidth}`,
      });

      const desktop = await this.checkResponsiveViewport(1280, 800);
      checks.push({
        name: 'desktop_no_horizontal_overflow',
        passed: !desktop.hasHorizontalOverflow,
        detail: `scrollWidth=${desktop.scrollWidth}, clientWidth=${desktop.clientWidth}`,
      });

      const consoleErrors = (await this.getConsoleLogs()).filter(
        (l) => l.type === 'error' || l.type === 'pageerror'
      );
      checks.push({
        name: 'no_console_errors',
        passed: consoleErrors.length === 0,
        detail: `Console errors: ${consoleErrors.length}`,
      });
    } catch (error) {
      checks.push({
        name: 'smoke_test_execution',
        passed: false,
        detail: error instanceof Error ? error.message : String(error),
      });
    }

    return {
      passed: checks.every((c) => c.passed),
      checks,
    };
  }

  async close(): Promise<void> {
    await this.browser?.close();
    this.browser = null;
    this.page = null;
  }
}

function requireBrowser(ctx: ToolExecutionContext): BrowserController {
  if (!ctx.browserController) {
    throw new Error('BrowserController is not configured in ToolExecutionContext.');
  }
  return ctx.browserController;
}

export function registerBrowserAndQATools(registry: ToolRegistry): void {
  registry.register({
    name: 'open_browser',
    description: 'Open a headless Playwright browser session, optionally navigating to a URL.',
    inputSchema: z.object({ url: z.string().optional() }),
    allowedAgents: ['qa'],
    execute: async (input, ctx) => requireBrowser(ctx).open(input.url),
  });

  registry.register({
    name: 'navigate_browser',
    description: 'Navigate the browser to a target URL and return status and title.',
    inputSchema: z.object({ url: z.string().url() }),
    allowedAgents: ['qa'],
    execute: async (input, ctx) => requireBrowser(ctx).navigate(input.url),
  });

  registry.register({
    name: 'take_screenshot',
    description: 'Capture a full-page screenshot of the current browser page.',
    inputSchema: z.object({ name: z.string().optional() }),
    allowedAgents: ['qa'],
    execute: async (input, ctx) => requireBrowser(ctx).screenshot(input.name),
  });

  registry.register({
    name: 'inspect_console',
    description: 'Retrieve browser console logs and page errors.',
    inputSchema: z.object({}),
    allowedAgents: ['qa'],
    execute: async (_input, ctx) => {
      const logs = await requireBrowser(ctx).getConsoleLogs();
      return {
        total: logs.length,
        errors: logs.filter((l) => l.type === 'error' || l.type === 'pageerror'),
        logs,
      };
    },
  });

  registry.register({
    name: 'inspect_page',
    description: 'Inspect DOM structure, headings, links, forms, images, and text length.',
    inputSchema: z.object({}),
    allowedAgents: ['qa'],
    execute: async (_input, ctx) => requireBrowser(ctx).inspectPage(),
  });

  registry.register({
    name: 'run_playwright_test',
    description: 'Run deterministic Playwright smoke tests against the preview URL.',
    inputSchema: z.object({ url: z.string().url() }),
    allowedAgents: ['qa'],
    execute: async (input, ctx) => requireBrowser(ctx).runSmokeTest(input.url),
  });

  registry.register({
    name: 'check_responsive_viewport',
    description: 'Resize browser viewport and check for horizontal overflow.',
    inputSchema: z.object({
      width: z.number().int().min(200).max(3840),
      height: z.number().int().min(200).max(2160),
    }),
    allowedAgents: ['qa'],
    execute: async (input, ctx) => requireBrowser(ctx).checkResponsiveViewport(input.width, input.height),
  });

  registry.register({
    name: 'create_qa_report',
    description: 'Save the structured QA report for the current generation.',
    inputSchema: z.object({
      report: QAReportSchema,
    }),
    allowedAgents: ['qa'],
    execute: async (input, ctx) => {
      if (!ctx.store) {
        return { saved: true, report: input.report };
      }
      const saved = await ctx.store.saveQAReport(ctx.generationId, input.report);
      return { saved: true, status: saved.status, issueCount: saved.issues.length };
    },
  });
}
