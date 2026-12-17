import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import {
  APPROVED_PACKAGES,
  BuildValidationReport,
  DEFAULT_LIMITS,
  DependencyNotAllowedError,
  SandboxSession,
} from '@aakaar/shared';
import { ExecCommandResult } from '../core/provider.js';
import { SandboxTerminal } from '../terminal/index.js';

const execFileAsync = promisify(execFile);

export interface BuildResult {
  success: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export function validateApprovedPackages(packages: string[]): void {
  for (const rawPkg of packages) {
    // Strip optional version specifier like react@18.2.0 or @types/react@18.0.0
    const pkgName = rawPkg.startsWith('@')
      ? `@${rawPkg.slice(1).split('@')[0]}`
      : rawPkg.split('@')[0] ?? '';

    if (!(APPROVED_PACKAGES as readonly string[]).includes(pkgName)) {
      throw new DependencyNotAllowedError(rawPkg, {
        approvedPackages: APPROVED_PACKAGES,
      });
    }
  }
}

export class BuildManager {
  private lastBuildResult: BuildResult | null = null;

  constructor(private readonly terminal: SandboxTerminal) {}

  async installDependencies(
    session: SandboxSession,
    packages: string[]
  ): Promise<ExecCommandResult> {
    validateApprovedPackages(packages);
    if (packages.length === 0) {
      return { exitCode: 0, stdout: 'No packages to install.', stderr: '', durationMs: 0, timedOut: false };
    }
    return this.terminal.runApprovedCommand(
      session,
      'npm',
      ['install', '--no-audit', '--no-fund', ...packages],
      { timeoutMs: DEFAULT_LIMITS.DEFAULT_BUILD_TIMEOUT_MS }
    );
  }

  async runBuild(session: SandboxSession, buildScript = 'build'): Promise<BuildResult> {
    const result = await this.terminal.runApprovedCommand(
      session,
      'npm',
      ['run', buildScript],
      { timeoutMs: DEFAULT_LIMITS.DEFAULT_BUILD_TIMEOUT_MS }
    );
    this.lastBuildResult = {
      success: result.exitCode === 0 && !result.timedOut,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
    };
    return this.lastBuildResult;
  }

  getLastBuildResult(): BuildResult | null {
    return this.lastBuildResult;
  }

  async validateProjectBuild(
    session: SandboxSession,
    workspaceRoot: string,
    buildScript = 'build'
  ): Promise<BuildValidationReport> {
    const start = Date.now();
    const errors: string[] = [];
    const staticChecks: Array<{ name: string; passed: boolean; detail?: string }> = [];
    const validatedAssets: string[] = [];
    const entryPoints: string[] = [];
    const missingDependencies: string[] = [];

    let pkgJson: {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    } | null = null;

    try {
      const raw = await fs.readFile(path.join(workspaceRoot, 'package.json'), 'utf8');
      pkgJson = JSON.parse(raw);
    } catch {
      pkgJson = null;
    }

    const allDeps = {
      ...(pkgJson?.dependencies ?? {}),
      ...(pkgJson?.devDependencies ?? {}),
    };
    const frameworkDeps = [
      'vite',
      'next',
      'react',
      'astro',
      'svelte',
      'vue',
      'nuxt',
      '@vitejs/plugin-react',
      'webpack',
      'parcel',
      'esbuild',
    ];
    const isFramework = frameworkDeps.some((dep) => dep in allDeps);

    const files = await collectFiles(workspaceRoot);
    const htmlFiles = files.filter((f) => f.endsWith('.html') || f.endsWith('.htm'));
    const cssFiles = files.filter((f) => f.endsWith('.css'));
    const jsFiles = files.filter((f) => f.endsWith('.js') || f.endsWith('.mjs'));

    const projectType: BuildValidationReport['projectType'] = isFramework
      ? 'framework'
      : htmlFiles.length > 0
        ? 'static_html'
        : 'unknown';

    const scriptCmd = pkgJson?.scripts?.[buildScript];
    const isFakeBuild = isFakeBuildCommand(scriptCmd);

    if (isFakeBuild) {
      errors.push(
        `Fake build script detected for "${buildScript}": "${scriptCmd}". Build scripts must perform real bundling or real static validation.`
      );
      staticChecks.push({
        name: 'no-fake-build-script',
        passed: false,
        detail: `Script "${scriptCmd}" is a no-op/print placeholder.`,
      });
    } else if (scriptCmd) {
      staticChecks.push({
        name: 'no-fake-build-script',
        passed: true,
      });
    }

    if (projectType === 'unknown') {
      errors.push('No framework configuration or HTML entrypoint found in workspace.');
      return {
        projectType,
        packageManager: pkgJson ? 'npm' : 'none',
        buildExecuted: false,
        isFakeBuild,
        passed: false,
        exitCode: 1,
        durationMs: Date.now() - start,
        stdout: '',
        stderr: errors.join('\n'),
        missingDependencies,
        validatedAssets,
        entryPoints,
        staticChecks,
        errors,
      };
    }

    if (projectType === 'framework') {
      for (const dep of Object.keys(allDeps)) {
        try {
          await fs.access(path.join(workspaceRoot, 'node_modules', dep));
        } catch {
          missingDependencies.push(dep);
        }
      }
      if (missingDependencies.length > 0) {
        errors.push(`Missing installed dependencies: ${missingDependencies.join(', ')}`);
      }

      if (isFakeBuild || !scriptCmd) {
        if (!scriptCmd) {
          errors.push(`Framework project is missing "${buildScript}" script in package.json.`);
        }
        return {
          projectType,
          packageManager: 'npm',
          buildExecuted: false,
          isFakeBuild,
          passed: false,
          exitCode: 1,
          durationMs: Date.now() - start,
          stdout: '',
          stderr: errors.join('\n'),
          missingDependencies,
          validatedAssets,
          entryPoints,
          staticChecks,
          errors,
        };
      }

      const buildRes = await this.runBuild(session, buildScript);
      if (!buildRes.success) {
        errors.push(`Framework build failed with exit code ${buildRes.exitCode}: ${buildRes.stderr || buildRes.stdout}`);
      }

      const outputDirs = ['dist', 'build', '.next', 'out'];
      let foundOutput = false;
      for (const dir of outputDirs) {
        try {
          const stat = await fs.stat(path.join(workspaceRoot, dir));
          if (stat.isDirectory()) {
            foundOutput = true;
            entryPoints.push(dir);
          }
        } catch {
          // ignore
        }
      }
      staticChecks.push({
        name: 'framework-build-output',
        passed: foundOutput,
        detail: foundOutput ? `Found output: ${entryPoints.join(', ')}` : 'No build output directory (dist/build/.next/out) produced.',
      });
      if (!foundOutput) {
        errors.push('Framework build did not produce an output directory (dist, build, .next, or out).');
      }

      return {
        projectType,
        packageManager: 'npm',
        buildExecuted: true,
        isFakeBuild: false,
        passed: buildRes.success && foundOutput && errors.length === 0,
        exitCode: buildRes.exitCode,
        durationMs: buildRes.durationMs,
        stdout: buildRes.stdout,
        stderr: buildRes.stderr,
        missingDependencies,
        validatedAssets,
        entryPoints,
        staticChecks,
        errors,
      };
    }

    // Static HTML deep validation
    const hasIndexHtml = htmlFiles.includes('index.html');
    if (hasIndexHtml) {
      entryPoints.push('index.html');
    } else {
      errors.push('Static site is missing root index.html entrypoint.');
    }
    staticChecks.push({
      name: 'entrypoint-index-html',
      passed: hasIndexHtml,
    });

    const allIds = new Set<string>();
    const htmlContents = new Map<string, string>();
    for (const rel of htmlFiles) {
      const content = await fs.readFile(path.join(workspaceRoot, rel), 'utf8');
      htmlContents.set(rel, content);
      for (const match of content.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) {
        if (match[1]) allIds.add(match[1]);
      }
    }

    // HTML structure checks
    let htmlValid = true;
    for (const [rel, content] of htmlContents.entries()) {
      const lower = content.toLowerCase();
      const missingTags: string[] = [];
      if (!lower.includes('<html')) missingTags.push('<html>');
      if (!lower.includes('<head')) missingTags.push('<head>');
      if (!lower.includes('<body')) missingTags.push('<body>');
      if (!lower.includes('</html>')) missingTags.push('</html>');
      if (!lower.includes('</body>')) missingTags.push('</body>');
      if (missingTags.length > 0) {
        htmlValid = false;
        errors.push(`${rel} is missing required HTML structure tags: ${missingTags.join(', ')}`);
      }
      validatedAssets.push(rel);
    }
    staticChecks.push({
      name: 'html-structure',
      passed: htmlValid,
    });

    // CSS brace & rule validation
    let cssValid = true;
    for (const rel of cssFiles) {
      const content = await fs.readFile(path.join(workspaceRoot, rel), 'utf8');
      const openBraces = (content.match(/\{/g) ?? []).length;
      const closeBraces = (content.match(/\}/g) ?? []).length;
      if (openBraces !== closeBraces || openBraces === 0) {
        cssValid = false;
        errors.push(
          openBraces === 0
            ? `${rel} contains no CSS rules.`
            : `${rel} has unbalanced braces ({: ${openBraces}, }: ${closeBraces}).`
        );
      }
      validatedAssets.push(rel);
    }
    staticChecks.push({
      name: 'css-syntax',
      passed: cssValid,
    });

    // JS syntax validation via node --check
    let jsValid = true;
    for (const rel of jsFiles) {
      const fullPath = path.join(workspaceRoot, rel);
      try {
        await execFileAsync('node', ['--check', fullPath], { timeout: 5000 });
        validatedAssets.push(rel);
      } catch (err) {
        jsValid = false;
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`JavaScript syntax error in ${rel}: ${msg}`);
      }
    }
    staticChecks.push({
      name: 'js-syntax',
      passed: jsValid,
    });

    // Local asset & internal link verification
    let assetsValid = true;
    for (const [rel, content] of htmlContents.entries()) {
      const baseDir = path.dirname(path.join(workspaceRoot, rel));
      const refs = [
        ...content.matchAll(/<(?:script|img|source)\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi),
        ...content.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi),
        ...content.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi),
      ];
      for (const m of refs) {
        const target = (m[1] ?? '').trim();
        if (
          !target ||
          target.startsWith('http://') ||
          target.startsWith('https://') ||
          target.startsWith('mailto:') ||
          target.startsWith('tel:') ||
          target.startsWith('data:') ||
          target.startsWith('javascript:')
        ) {
          continue;
        }
        if (target.startsWith('#')) {
          const anchor = target.slice(1);
          if (anchor && !allIds.has(anchor)) {
            assetsValid = false;
            errors.push(`${rel} links to missing anchor "#${anchor}".`);
          }
          continue;
        }
        const cleanTarget = target.split(/[?#]/)[0];
        if (!cleanTarget) continue;
        const resolved = cleanTarget.startsWith('/')
          ? path.join(workspaceRoot, cleanTarget.slice(1))
          : path.resolve(baseDir, cleanTarget);
        const candidates = [
          resolved,
          `${resolved}.html`,
          path.join(resolved, 'index.html'),
        ];
        let found = false;
        for (const candidate of candidates) {
          try {
            await fs.access(candidate);
            found = true;
            break;
          } catch {
            // continue
          }
        }
        if (!found) {
          assetsValid = false;
          errors.push(`${rel} references missing local asset or route "${target}".`);
        }
      }
    }
    staticChecks.push({
      name: 'local-assets-and-links',
      passed: assetsValid,
    });

    // Run real build script if present and not fake
    let buildExecuted = false;
    let stdout = '';
    let stderr = '';
    let exitCode = 0;
    if (scriptCmd && !isFakeBuild) {
      const buildRes = await this.runBuild(session, buildScript);
      buildExecuted = true;
      stdout = buildRes.stdout;
      stderr = buildRes.stderr;
      exitCode = buildRes.exitCode;
      if (!buildRes.success) {
        errors.push(`Static site build script failed: ${buildRes.stderr || buildRes.stdout}`);
      }
    }

    const passed = !isFakeBuild && errors.length === 0;
    return {
      projectType,
      packageManager: pkgJson ? 'npm' : 'none',
      buildExecuted,
      isFakeBuild,
      passed,
      exitCode: passed ? exitCode : exitCode || 1,
      durationMs: Date.now() - start,
      stdout,
      stderr: stderr || errors.join('\n'),
      missingDependencies,
      validatedAssets: Array.from(new Set(validatedAssets)),
      entryPoints,
      staticChecks,
      errors,
    };
  }
}

function isFakeBuildCommand(cmd?: string): boolean {
  if (!cmd) return false;
  const trimmed = cmd.trim();
  if (/^(echo|true|:)\b/i.test(trimmed)) return true;
  if (/^node\s+-e\s+/i.test(trimmed) && /console\.log/i.test(trimmed) && !/fs|build|validate|check/i.test(trimmed)) {
    return true;
  }
  return false;
}

async function collectFiles(rootDir: string, currentDir = rootDir): Promise<string[]> {
  const results: string[] = [];
  let entries;
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await collectFiles(rootDir, full)));
    } else if (entry.isFile()) {
      results.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return results;
}
