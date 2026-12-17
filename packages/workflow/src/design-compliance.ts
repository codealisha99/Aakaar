import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  BuilderOutput,
  BusinessSpecification,
  ComplianceViolation,
  DesignComplianceReport,
  DesignSpecification,
} from '@aakaar/shared';

interface WorkspaceSourceFile {
  relPath: string;
  ext: string;
  content: string;
}

const SOURCE_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.svg',
]);

const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', '.next', 'coverage']);

async function collectWorkspaceSources(
  rootDir: string,
  currentDir = rootDir
): Promise<WorkspaceSourceFile[]> {
  const results: WorkspaceSourceFile[] = [];
  let entries;
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) {
        results.push(...(await collectWorkspaceSources(rootDir, fullPath)));
      }
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!SOURCE_EXTENSIONS.has(ext)) continue;
    try {
      const content = await fs.readFile(fullPath, 'utf8');
      results.push({
        relPath: path.relative(rootDir, fullPath).replace(/\\/g, '/'),
        ext,
        content,
      });
    } catch {
      // Skip unreadable files
    }
  }
  return results;
}

function slugify(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractPrimaryFontName(fontSpec: string): string {
  const first = fontSpec.split(',')[0] ?? fontSpec;
  return first.replace(/['"]/g, '').trim().toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function validateDesignCompliance(
  workspaceRoot: string,
  designSpec: DesignSpecification,
  builderOutput?: Partial<BuilderOutput>,
  businessSpec?: BusinessSpecification
): Promise<DesignComplianceReport> {
  const files = await collectWorkspaceSources(workspaceRoot);
  const htmlFiles = files.filter((f) => f.ext === '.html' || f.ext === '.htm');
  const cssFiles = files.filter((f) => f.ext === '.css');
  const scriptFiles = files.filter(
    (f) => f.ext === '.js' || f.ext === '.mjs' || f.ext === '.ts' || f.ext === '.tsx' || f.ext === '.jsx'
  );

  const allHtml = htmlFiles.map((f) => f.content).join('\n');
  const allCss = cssFiles.map((f) => f.content).join('\n') + '\n' + allHtml;
  const allCode = files.map((f) => f.content).join('\n');
  const allHtmlLower = allHtml.toLowerCase();
  const allCssLower = allCss.toLowerCase();
  const allCodeLower = allCode.toLowerCase();

  const passed: string[] = [];
  const failed: string[] = [];
  const warnings: string[] = [];
  const missingRequirements: string[] = [];
  const violations: ComplianceViolation[] = [];

  if (files.length === 0) {
    violations.push({
      requirementId: 'workspace.files',
      category: 'page_coverage',
      severity: 'critical',
      description: 'No website source files found in workspace.',
    });
    return {
      overallStatus: 'failed',
      passed: [],
      failed: ['workspace.files'],
      warnings: [],
      missingRequirements: ['Website source files'],
      violations,
      coverage: {
        pages: 0,
        sections: 0,
        components: 0,
        tokens: 0,
        interactions: 0,
        accessibility: 0,
      },
    };
  }

  // 1. Page & Section Coverage
  const totalPages = designSpec.pageStructure.length || 1;
  let matchedPages = 0;
  let totalSections = 0;
  let matchedSections = 0;
  const missingPagesSet = new Set<string>();
  const missingSectionsSet = new Set<string>();

  for (const page of designSpec.pageStructure) {
    const route = page.route.trim();
    const cleanRoute = route === '/' ? 'index' : route.replace(/^\/+|\/+$/g, '');
    const routeSlug = slugify(cleanRoute);

    let pageFound = false;
    if (route === '/') {
      pageFound =
        htmlFiles.some((f) => f.relPath === 'index.html' || f.relPath.endsWith('/index.html')) ||
        scriptFiles.some((f) => /app\.(tsx|jsx|ts|js)$/i.test(f.relPath));
    } else {
      pageFound =
        htmlFiles.some(
          (f) =>
            f.relPath === `${cleanRoute}.html` ||
            f.relPath === `${cleanRoute}/index.html` ||
            f.relPath.endsWith(`/${cleanRoute}.html`)
        ) ||
        allCodeLower.includes(`href="${route.toLowerCase()}"`) ||
        allCodeLower.includes(`href="#${routeSlug}"`) ||
        allCodeLower.includes(`data-route="${route.toLowerCase()}"`);
    }

    if (pageFound) {
      matchedPages++;
      passed.push(`page:${route}`);
    } else {
      missingPagesSet.add(route);
      failed.push(`page:${route}`);
      missingRequirements.push(`Page ${route} (${page.title})`);
      violations.push({
        requirementId: `page:${route}`,
        category: 'page_coverage',
        severity: 'critical',
        description: `Required page route "${route}" (${page.title}) was not found in generated HTML/routes.`,
      });
    }

    for (const section of page.sections) {
      totalSections++;
      const sectionSlug = slugify(section.name);
      const sectionLower = section.name.toLowerCase();
      const tokens = sectionLower.split(/\s+/).filter((t) => t.length >= 3);
      const hasSectionMarker =
        allCodeLower.includes(`id="${sectionSlug}"`) ||
        allCodeLower.includes(`data-section="${sectionSlug}"`) ||
        allCodeLower.includes(`class="${sectionSlug}`) ||
        new RegExp(`<h[1-6][^>]*>[^<]*${escapeRegExp(sectionLower)}`, 'i').test(allCode) ||
        (tokens.length > 0 &&
          tokens.every((t) => allHtmlLower.includes(t) || allCodeLower.includes(`id="${t}"`)));

      if (hasSectionMarker) {
        matchedSections++;
        passed.push(`section:${route}:${section.name}`);
      } else {
        missingSectionsSet.add(section.name);
        failed.push(`section:${route}:${section.name}`);
        missingRequirements.push(`Section "${section.name}" on ${route}`);
        violations.push({
          requirementId: `section:${route}:${section.name}`,
          category: 'page_coverage',
          severity: 'high',
          description: `Required section "${section.name}" for route "${route}" was not detected in markup.`,
        });
      }
    }
  }

  // 2. Component Coverage
  const totalComponents = designSpec.componentSpecifications.length || 1;
  let matchedComponents = 0;
  for (const comp of designSpec.componentSpecifications) {
    const compSlug = slugify(comp.name);
    const compLower = comp.name.toLowerCase();
    const semanticMatch =
      (compLower.includes('nav') && allHtmlLower.includes('<nav')) ||
      (compLower.includes('header') && allHtmlLower.includes('<header')) ||
      (compLower.includes('footer') && allHtmlLower.includes('<footer')) ||
      (compLower.includes('form') && allHtmlLower.includes('<form')) ||
      (compLower.includes('hero') && (allCodeLower.includes('hero') || allHtmlLower.includes('<h1'))) ||
      allCodeLower.includes(compSlug) ||
      allCodeLower.includes(compLower);

    if (semanticMatch) {
      matchedComponents++;
      passed.push(`component:${comp.name}`);
    } else {
      failed.push(`component:${comp.name}`);
      missingRequirements.push(`Component ${comp.name}`);
      violations.push({
        requirementId: `component:${comp.name}`,
        category: 'component_coverage',
        severity: 'high',
        description: `Specified component "${comp.name}" (${comp.purpose}) was not found in generated implementation.`,
      });
    }
  }

  // 3. Design Tokens
  const colorEntries = Object.entries(designSpec.colorTokens);
  const headingFont = extractPrimaryFontName(designSpec.typography.headingFont);
  const bodyFont = extractPrimaryFontName(designSpec.typography.bodyFont);
  const totalTokenChecks = colorEntries.length + 2;
  let matchedTokenChecks = 0;

  for (const [tokenName, tokenValue] of colorEntries) {
    const valLower = tokenValue.trim().toLowerCase();
    if (allCssLower.includes(valLower)) {
      matchedTokenChecks++;
      passed.push(`token:color:${tokenName}`);
    } else {
      failed.push(`token:color:${tokenName}`);
      missingRequirements.push(`Color token ${tokenName} (${tokenValue})`);
      violations.push({
        requirementId: `token:color:${tokenName}`,
        category: 'design_tokens',
        severity: 'high',
        description: `Design color token "${tokenName}: ${tokenValue}" is missing from CSS/styles.`,
      });
    }
  }

  for (const [fontKey, fontName] of [
    ['headingFont', headingFont],
    ['bodyFont', bodyFont],
  ] as const) {
    if (fontName && allCssLower.includes(fontName)) {
      matchedTokenChecks++;
      passed.push(`token:typography:${fontKey}`);
    } else {
      failed.push(`token:typography:${fontKey}`);
      missingRequirements.push(`Typography ${fontKey} (${fontName})`);
      violations.push({
        requirementId: `token:typography:${fontKey}`,
        category: 'design_tokens',
        severity: 'medium',
        description: `Design typography font "${fontName}" (${fontKey}) was not found in CSS/HTML.`,
      });
    }
  }

  // 4. Navigation & Interactions
  const interactionChecks: Array<{ id: string; ok: boolean; desc: string; severity: 'high' | 'medium' }> = [];
  if (designSpec.pageStructure.length > 1 || allHtmlLower.includes('<nav')) {
    const hasNav = allHtmlLower.includes('<nav') && /<a\s+[^>]*href=/i.test(allHtml);
    interactionChecks.push({
      id: 'interaction:navigation',
      ok: hasNav,
      desc: 'Primary <nav> with working <a> links must be present.',
      severity: 'high',
    });
  }

  for (let idx = 0; idx < designSpec.interactionRequirements.length; idx++) {
    const req = designSpec.interactionRequirements[idx];
    if (!req) continue;
    const reqLower = req.toLowerCase();
    let ok = true;
    if (/^\s*(no|never|avoid|do not|don't|without)\b/.test(reqLower)) {
      // Prohibitions ("No carousels...") can't be proven by presence checks; QA judges them.
      ok = true;
    } else if (/scroll/.test(reqLower) && !/scroll\s*(to|into)|smooth/.test(reqLower)) {
      ok = allCodeLower.includes('scroll') && allCodeLower.includes('addeventlistener');
    } else if (/mailto:/.test(reqLower)) {
      ok = allCodeLower.includes('mailto:');
    } else if (/\b(form|forms|submit|inquiry|enquiry|newsletter|reserve|reservation|sign[- ]?up)\b/.test(reqLower)) {
      ok = allHtmlLower.includes('<form') && /<(input|textarea|select)/i.test(allHtml);
    } else if (/filter|tab|toggle|modal|drawer|menu|accordion|cart|carousel/.test(reqLower)) {
      ok =
        allHtmlLower.includes('<button') &&
        (allCodeLower.includes('addeventlistener') ||
          allCodeLower.includes('onclick') ||
          allCodeLower.includes('onchange'));
    } else if (/nav|link|scroll|route/.test(reqLower)) {
      ok = /<a\s+[^>]*href=/i.test(allHtml);
    }
    interactionChecks.push({
      id: `interaction:${idx + 1}`,
      ok,
      desc: `Interaction requirement not satisfied: "${req}"`,
      severity: 'high',
    });
  }

  let matchedInteractions = 0;
  for (const check of interactionChecks) {
    if (check.ok) {
      matchedInteractions++;
      passed.push(check.id);
    } else {
      failed.push(check.id);
      missingRequirements.push(check.desc);
      violations.push({
        requirementId: check.id,
        category: 'navigation_interaction',
        severity: check.severity,
        description: check.desc,
      });
    }
  }

  // 5. Responsive Rules
  const hasViewportMeta = /<meta\s+[^>]*name=["']viewport["']/i.test(allHtml);
  const hasMediaQueries = /@media\s*\(/i.test(allCss);
  if (!hasViewportMeta) {
    failed.push('responsive:viewport-meta');
    violations.push({
      requirementId: 'responsive:viewport-meta',
      category: 'responsive',
      severity: 'high',
      description: 'HTML is missing <meta name="viewport" ...> for responsive rendering.',
    });
  } else {
    passed.push('responsive:viewport-meta');
  }
  if (!hasMediaQueries && designSpec.responsiveRules.length > 0) {
    failed.push('responsive:media-queries');
    violations.push({
      requirementId: 'responsive:media-queries',
      category: 'responsive',
      severity: 'high',
      description: 'No CSS @media breakpoints found despite responsiveRules in DesignSpecification.',
    });
  } else {
    passed.push('responsive:media-queries');
  }

  // 6. Accessibility Checks
  const a11yChecks = [
    {
      id: 'a11y:lang',
      ok: /<html\s+[^>]*lang=/i.test(allHtml),
      desc: 'HTML root element is missing lang attribute.',
      severity: 'high' as const,
    },
    {
      id: 'a11y:title',
      ok: /<title>[^<]+<\/title>/i.test(allHtml),
      desc: 'Document is missing a non-empty <title>.',
      severity: 'medium' as const,
    },
    {
      id: 'a11y:landmarks',
      ok: allHtmlLower.includes('<main') && allHtmlLower.includes('<footer'),
      desc: 'Page is missing semantic <main> and <footer> landmarks.',
      severity: 'high' as const,
    },
    {
      id: 'a11y:focus-styles',
      ok: /:focus(-visible)?\b/i.test(allCss),
      desc: 'CSS is missing visible :focus or :focus-visible styles.',
      severity: 'medium' as const,
    },
  ];

  // Check images without alt
  const imgTags = allHtml.match(/<img\b[^>]*>/gi) ?? [];
  const imgMissingAlt = imgTags.some((tag) => !/\balt\s*=/i.test(tag));
  a11yChecks.push({
    id: 'a11y:img-alt',
    ok: !imgMissingAlt,
    desc: 'One or more <img> tags are missing an alt attribute.',
    severity: 'high',
  });

  // Check form controls have labels or aria-label
  const hasFormInputs = /<(input|textarea|select)\b/i.test(allHtml);
  if (hasFormInputs) {
    const hasLabels = /<label\b/i.test(allHtml) || /\baria-label\s*=/i.test(allHtml);
    a11yChecks.push({
      id: 'a11y:form-labels',
      ok: hasLabels,
      desc: 'Form inputs are missing associated <label> or aria-label attributes.',
      severity: 'high',
    });
  }

  let matchedA11y = 0;
  for (const check of a11yChecks) {
    if (check.ok) {
      matchedA11y++;
      passed.push(check.id);
    } else {
      if (check.severity === 'high') {
        failed.push(check.id);
      } else {
        warnings.push(check.id);
      }
      violations.push({
        requirementId: check.id,
        category: 'accessibility',
        severity: check.severity,
        description: check.desc,
      });
    }
  }

  // 7. Manifest Integrity Cross-Check
  if (builderOutput?.implementationManifest) {
    const manifest = builderOutput.implementationManifest;
    for (const claimedPage of manifest.implementedPages) {
      if (missingPagesSet.has(claimedPage)) {
        failed.push(`manifest:page:${claimedPage}`);
        violations.push({
          requirementId: `manifest:page:${claimedPage}`,
          category: 'manifest_integrity',
          severity: 'critical',
          description: `Builder implementationManifest claims page "${claimedPage}" is implemented, but it was not found in source files.`,
        });
      }
    }
    for (const claimedSection of manifest.implementedSections) {
      if (missingSectionsSet.has(claimedSection)) {
        failed.push(`manifest:section:${claimedSection}`);
        violations.push({
          requirementId: `manifest:section:${claimedSection}`,
          category: 'manifest_integrity',
          severity: 'high',
          description: `Builder implementationManifest claims section "${claimedSection}" is implemented, but it was not found in source files.`,
        });
      }
    }
    if (manifest.outstandingRequirements.length > 0) {
      warnings.push(
        `manifest:outstanding:${manifest.outstandingRequirements.join(', ')}`
      );
    }
  }

  // 8. Deterministic Content Quality Checks (prompt leakage, duplicate pages, contact form, products)
  const promptLeakagePatterns = [
    /create a complete,?\s+distinctive website/i,
    /do not invent (?:a )?real street address/i,
    /perform real browser qa/i,
    /keep the successful preview available/i,
    /build the homepage,\s*our story/i,
  ];
  const leakedPhrases = promptLeakagePatterns.filter((rx) => rx.test(allHtml));
  if (leakedPhrases.length > 0) {
    failed.push('content:prompt-leakage');
    violations.push({
      requirementId: 'content:prompt-leakage',
      category: 'navigation_interaction',
      severity: 'critical',
      description: 'Raw generation prompt instructions leaked into customer-facing HTML copy.',
    });
  } else {
    passed.push('content:no-prompt-leakage');
  }

  if (htmlFiles.length > 1) {
    const mainBodies = new Map<string, string[]>();
    for (const hf of htmlFiles) {
      const m = hf.content.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
      const normalized = (m ? m[1] ?? '' : hf.content)
        .replace(/<h1[^>]*>[\s\S]*?<\/h1>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      if (normalized.length > 0) {
        const list = mainBodies.get(normalized) ?? [];
        list.push(hf.relPath);
        mainBodies.set(normalized, list);
      }
    }
    const duplicates = Array.from(mainBodies.values()).filter((paths) => paths.length > 1);
    if (duplicates.length > 0) {
      failed.push('content:duplicate-pages');
      violations.push({
        requirementId: 'content:duplicate-pages',
        category: 'page_coverage',
        severity: 'high',
        description: `Multiple pages share identical <main> body copy: ${duplicates.map((d) => d.join(' & ')).join('; ')}`,
      });
    } else {
      passed.push('content:distinct-pages');
    }
  }

  const contactFile = htmlFiles.find(
    (f) => f.relPath === 'contact.html' || f.relPath.endsWith('/contact.html')
  );
  const expectsEnquiryForm = designSpec.interactionRequirements.some((r) =>
    /form|enquiry|inquiry|contact/i.test(r)
  );
  if (contactFile && expectsEnquiryForm) {
    if (!/<form\b/i.test(contactFile.content)) {
      failed.push('content:contact-form-missing');
      violations.push({
        requirementId: 'content:contact-form-missing',
        category: 'navigation_interaction',
        severity: 'high',
        filePath: contactFile.relPath,
        description: 'Contact page (contact.html) is missing an enquiry <form>.',
      });
    } else {
      passed.push('content:contact-form-present');
    }
  }

  if (businessSpec?.productsOrServices && businessSpec.productsOrServices.length > 0) {
    const missingProducts = businessSpec.productsOrServices
      .map((p) => p.name)
      .filter((name) => !allHtmlLower.includes(name.toLowerCase()));
    if (missingProducts.length > 0) {
      failed.push('content:missing-products');
      violations.push({
        requirementId: 'content:missing-products',
        category: 'page_coverage',
        severity: 'high',
        description: `Required business products missing from generated HTML: ${missingProducts.join(', ')}`,
      });
    } else {
      passed.push('content:products-present');
    }
  }

  const hasBlockingViolation = violations.some(
    (v) => v.severity === 'critical' || v.severity === 'high'
  );
  const overallStatus: DesignComplianceReport['overallStatus'] = hasBlockingViolation
    ? 'failed'
    : violations.length > 0
      ? 'passed_with_warnings'
      : 'passed';

  return {
    overallStatus,
    passed,
    failed,
    warnings,
    missingRequirements,
    violations,
    coverage: {
      pages: matchedPages / totalPages,
      sections: totalSections > 0 ? matchedSections / totalSections : 1,
      components: matchedComponents / totalComponents,
      tokens: matchedTokenChecks / totalTokenChecks,
      interactions:
        interactionChecks.length > 0
          ? matchedInteractions / interactionChecks.length
          : 1,
      accessibility: matchedA11y / a11yChecks.length,
    },
  };
}
