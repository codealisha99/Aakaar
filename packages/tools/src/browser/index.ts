import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, type Browser, type Page } from 'playwright';
import { z } from 'zod';
import { QAReport, QAReportSchema } from '@aakaar/shared';
import { BrowserController, ToolExecutionContext, ToolRegistry } from '../registry/index.js';

const require = createRequire(import.meta.url);
let cachedAxeSource: string | null = null;

function getAxeSource(): string {
  if (!cachedAxeSource) {
    const axePath = require.resolve('axe-core/axe.min.js');
    cachedAxeSource = readFileSync(axePath, 'utf8');
  }
  return cachedAxeSource;
}

function resolveChromiumExecutablePath(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  try {
    const defaultPath = chromium.executablePath();
    if (defaultPath && existsSync(defaultPath)) {
      return defaultPath;
    }
  } catch {
    // ignore
  }
  const systemCandidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return systemCandidates.find((p) => existsSync(p));
}

export class PlaywrightBrowserController implements BrowserController {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private readonly consoleLogs: Array<{ type: string; text: string }> = [];
  private readonly networkErrors: string[] = [];

  constructor(private readonly screenshotDir = path.join(process.cwd(), 'tmp', 'qa-screenshots')) {}

  private async ensurePage(): Promise<Page> {
    if (!this.browser) {
      const executablePath = resolveChromiumExecutablePath();
      this.browser = await chromium.launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
      });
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
      this.page.on('requestfailed', (req) => {
        this.networkErrors.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText ?? 'failed'}`);
      });
      this.page.on('response', (res) => {
        if (res.status() >= 400) {
          this.networkErrors.push(`${res.status()} ${res.url()}`);
        }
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

  async runFullBrowserQA(
    url: string,
    options?: { routes?: string[]; screenshotDir?: string }
  ): Promise<QAReport> {
    const executablePath = resolveChromiumExecutablePath();
    const isolatedBrowser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });

    const qaExecutionId = `qa_exec_${randomUUID().slice(0, 8)}`;
    const browserContextId = `ctx_${randomUUID().slice(0, 8)}`;
    const context = await isolatedBrowser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const localConsoleLogs: Array<{ type: string; text: string }> = [];
    const localNetworkErrors: string[] = [];

    page.on('console', (msg) => {
      localConsoleLogs.push({ type: msg.type(), text: msg.text() });
    });
    page.on('pageerror', (err) => {
      localConsoleLogs.push({ type: 'pageerror', text: err.message });
    });
    page.on('requestfailed', (req) => {
      localNetworkErrors.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText ?? 'failed'}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        localNetworkErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    const browserVersion = isolatedBrowser.version() ?? 'unknown';
    const targetScreenshotDir = options?.screenshotDir ?? this.screenshotDir;
    await fs.mkdir(targetScreenshotDir, { recursive: true });

    const issues: QAReport['issues'] = [];
    const failedAssertions: string[] = [];
    const functionalTests: Array<{ name: string; passed: boolean; detail?: string }> = [];
    const pagesTested: string[] = [];
    const screenshots: string[] = [];

    const baseUrl = new URL(url);
    const routesToTest = Array.from(new Set(['/', ...(options?.routes ?? [])]));

    const inspectIsolatedPage = () =>
      page.evaluate(() => {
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

    try {
      for (const route of routesToTest) {
        const targetUrl = route === '/' ? url : new URL(route, baseUrl.origin).toString();
        try {
          const response = await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 15_000 });
          const statusCode = response ? response.status() : null;
          pagesTested.push(route);
          const statusOk = statusCode !== null && statusCode < 400;
          if (!statusOk) {
            const msg = `Route ${route} returned HTTP ${statusCode}`;
            failedAssertions.push(msg);
            issues.push({
              severity: 'critical',
              category: 'functionality',
              description: msg,
              affected_page: route,
              suggested_fix: 'Ensure the server serves this route with HTTP 200.',
            });
          }

          const inspected = await inspectIsolatedPage();
          if (inspected.bodyTextLength === 0) {
            const msg = `Route ${route} rendered empty body text`;
            failedAssertions.push(msg);
            issues.push({
              severity: 'critical',
              category: 'functionality',
              description: msg,
              affected_page: route,
              suggested_fix: 'Render visible page content inside <body>.',
            });
          }
          if (inspected.brokenImages > 0) {
            const msg = `Route ${route} has ${inspected.brokenImages} broken image(s)`;
            failedAssertions.push(msg);
            issues.push({
              severity: 'high',
              category: 'visual',
              description: msg,
              affected_page: route,
              suggested_fix: 'Ensure all <img> src attributes point to valid local or reachable assets.',
            });
          }
        } catch (err) {
          const msg = `Failed to load route ${route}: ${err instanceof Error ? err.message : String(err)}`;
          failedAssertions.push(msg);
          issues.push({
            severity: 'critical',
            category: 'functionality',
            description: msg,
            affected_page: route,
            suggested_fix: 'Verify the preview server is running and serving the route.',
          });
        }
      }

      // Return to primary URL for viewport, interactive, and axe-core checks
      try {
        await page.goto(url, { waitUntil: 'networkidle', timeout: 15_000 });
      } catch {
        // Primary URL already recorded in routesToTest failure above
      }

      // Responsive viewports
      const viewports = [
        { name: 'mobile', width: 375, height: 812 },
        { name: 'tablet', width: 768, height: 1024 },
        { name: 'desktop', width: 1440, height: 900 },
      ];
      const viewportsTested: Array<{
        name: string;
        width: number;
        height: number;
        hasHorizontalOverflow: boolean;
        passed: boolean;
      }> = [];

      for (const vp of viewports) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const res = await page.evaluate(() => ({
          width: window.innerWidth,
          height: window.innerHeight,
          hasHorizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        const passed = !res.hasHorizontalOverflow;
        viewportsTested.push({
          name: vp.name,
          width: res.width,
          height: res.height,
          hasHorizontalOverflow: res.hasHorizontalOverflow,
          passed,
        });
        if (res.hasHorizontalOverflow) {
          const msg = `Horizontal overflow detected at ${vp.width}x${vp.height} (scrollWidth=${res.scrollWidth}, clientWidth=${res.clientWidth})`;
          failedAssertions.push(msg);
          issues.push({
            severity: 'high',
            category: 'responsive',
            description: msg,
            affected_page: '/',
            suggested_fix: 'Use responsive widths/max-width: 100% and media queries to eliminate horizontal overflow.',
          });
        }
        const shotPath = path.join(targetScreenshotDir, `${qaExecutionId}-${vp.name}-${vp.width}x${vp.height}.png`);
        await page.screenshot({ path: shotPath, fullPage: true });
        screenshots.push(shotPath);
      }

      // Set back to desktop for functional & a11y checks
      await page.setViewportSize({ width: 1440, height: 900 });

      // Functional check 1: Navigation links
      const navLinkCount = await page.locator('nav a[href]').count();
      functionalTests.push({
        name: 'navigation-links-present',
        passed: navLinkCount > 0,
        detail: `Found ${navLinkCount} navigation link(s)`,
      });
      if (navLinkCount === 0) {
        failedAssertions.push('No navigation links found in <nav>.');
        issues.push({
          severity: 'high',
          category: 'functionality',
          description: 'No navigation links found in <nav>.',
          affected_page: '/',
          suggested_fix: 'Add <nav> with working <a href="..."> links.',
        });
      }

      // Functional check 2: Interactive buttons (e.g. filters/tabs)
      const interactiveButtons = page.locator('button:not([type="submit"])');
      const btnCount = await interactiveButtons.count();
      if (btnCount > 0) {
        try {
          await interactiveButtons.first().click({ timeout: 3000 });
          functionalTests.push({
            name: 'interactive-button-click',
            passed: true,
            detail: `Clicked interactive button (total=${btnCount})`,
          });
        } catch (err) {
          const msg = `Interactive button click failed: ${err instanceof Error ? err.message : String(err)}`;
          functionalTests.push({ name: 'interactive-button-click', passed: false, detail: msg });
          failedAssertions.push(msg);
          issues.push({
            severity: 'high',
            category: 'functionality',
            description: msg,
            affected_page: '/',
            suggested_fix: 'Ensure interactive buttons are visible and clickable.',
          });
        }
      }

      // Functional check 3: Form validation & submission
      const formCount = await page.locator('form').count();
      if (formCount > 0) {
        try {
          const form = page.locator('form').first();
          const inputs = form.locator('input:not([type="hidden"]):not([type="submit"]), textarea');
          const inputCount = await inputs.count();
          for (let i = 0; i < inputCount; i++) {
            const inp = inputs.nth(i);
            const type = (await inp.getAttribute('type')) ?? 'text';
            if (type === 'email') {
              await inp.fill('qa@example.com');
            } else if (type === 'tel') {
              await inp.fill('555-0199');
            } else if (type === 'number') {
              await inp.fill('2');
            } else {
              await inp.fill('QA Verification Entry');
            }
          }
          const submitBtn = form.locator('button[type="submit"], input[type="submit"]').first();
          if ((await submitBtn.count()) > 0) {
            await submitBtn.click({ timeout: 3000 });
          }
          functionalTests.push({
            name: 'form-submission',
            passed: true,
            detail: `Filled ${inputCount} field(s) and submitted form`,
          });
        } catch (err) {
          const msg = `Form submission test failed: ${err instanceof Error ? err.message : String(err)}`;
          functionalTests.push({ name: 'form-submission', passed: false, detail: msg });
          failedAssertions.push(msg);
          issues.push({
            severity: 'high',
            category: 'functionality',
            description: msg,
            affected_page: '/',
            suggested_fix: 'Ensure forms and submit buttons are interactive.',
          });
        }
      }

      // Axe-core accessibility audit
      let accessibilityResults: QAReport['accessibilityResults'];
      try {
        await page.addScriptTag({ content: getAxeSource() });
        const axeReport = await page.evaluate(async () => {
          const w = window as unknown as {
            axe: {
              run: () => Promise<{
                violations: Array<{ id: string; impact?: string; description: string; nodes: unknown[] }>;
              }>;
            };
          };
          return w.axe.run();
        });
        accessibilityResults = {
          engine: 'axe-core',
          violationCount: axeReport.violations.length,
          violations: axeReport.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            description: v.description,
            nodes: v.nodes.length,
          })),
        };
        for (const v of axeReport.violations) {
          const sev: 'critical' | 'high' | 'medium' | 'low' =
            v.impact === 'critical'
              ? 'critical'
              : v.impact === 'serious'
                ? 'high'
                : v.impact === 'moderate'
                  ? 'medium'
                  : 'low';
          if (sev === 'critical' || sev === 'high') {
            failedAssertions.push(`a11y(${v.id}): ${v.description}`);
          }
          issues.push({
            severity: sev,
            category: 'accessibility',
            description: `[${v.id}] ${v.description} (${v.nodes.length} node(s))`,
            affected_page: '/',
            suggested_fix: `Fix axe-core rule ${v.id}: ${v.description}`,
          });
        }
      } catch (err) {
        const msg = `axe-core execution failed: ${err instanceof Error ? err.message : String(err)}`;
        failedAssertions.push(msg);
        issues.push({
          severity: 'high',
          category: 'accessibility',
          description: msg,
          affected_page: '/',
          suggested_fix: 'Ensure page renders valid DOM for axe-core audit.',
        });
      }

      const consoleErrors = localConsoleLogs
        .filter((l) => l.type === 'error' || l.type === 'pageerror')
        .map((l) => l.text);
      for (const errText of consoleErrors) {
        failedAssertions.push(`Console error: ${errText}`);
        issues.push({
          severity: 'high',
          category: 'functionality',
          description: `Console error: ${errText}`,
          affected_page: '/',
          suggested_fix: 'Resolve runtime JavaScript console/page errors.',
        });
      }
      for (const netErr of localNetworkErrors) {
        failedAssertions.push(`Network error: ${netErr}`);
        issues.push({
          severity: 'high',
          category: 'functionality',
          description: `Network error: ${netErr}`,
          affected_page: '/',
          suggested_fix: 'Ensure all requested assets and endpoints return HTTP 2xx.',
        });
      }

      const hasBlockingIssue = issues.some((i) => i.severity === 'critical' || i.severity === 'high');
      const status: QAReport['status'] =
        hasBlockingIssue || failedAssertions.length > 0 ? 'failed' : 'passed';

      return {
        status,
        executionMode: 'real_browser',
        qaExecutionId,
        browserContextId,
        browserName: 'chromium',
        browserVersion,
        pagesTested,
        viewportsTested,
        functionalTests,
        accessibilityResults,
        consoleErrors,
        networkErrors: [...localNetworkErrors],
        screenshots,
        failedAssertions,
        summary:
          status === 'passed'
            ? `Real Playwright + axe-core QA passed across ${pagesTested.length} page(s) and ${viewportsTested.length} viewport(s).`
            : `Real Playwright QA failed with ${failedAssertions.length} assertion failure(s).`,
        issues,
        checksRun: [
          'navigation_and_status',
          'broken_images',
          'responsive_375x812',
          'responsive_768x1024',
          'responsive_1440x900',
          'interactive_controls',
          'axe_core_accessibility',
          'console_and_network_errors',
        ],
        createdAt: new Date().toISOString(),
      };
    } finally {
      await context.close().catch(() => {});
      await isolatedBrowser.close().catch(() => {});
    }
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
