import { MockLanguageModelV1 } from 'ai/test';
import type { BusinessSpecification, DesignSpecification } from '@aakaar/shared';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeCustomerCopy(businessSpec: BusinessSpecification): string {
  const raw = businessSpec.description.trim();
  if (/^(create|build|design|make)\s+(a|an)\s+/i.test(raw)) {
    return `${businessSpec.businessName} is a ${businessSpec.industry.toLowerCase()} shaped by a ${businessSpec.brandTone.toLowerCase()} approach for ${businessSpec.targetAudience.toLowerCase()}.`;
  }
  return raw;
}

function extractPromptText(prompt: unknown): string {
  if (typeof prompt === 'string') return prompt;
  if (Array.isArray(prompt)) {
    return prompt
      .map((m) => {
        if (typeof m === 'string') return m;
        if (m && typeof m === 'object' && 'content' in m) {
          const c = (m as { content: unknown }).content;
          if (typeof c === 'string') return c;
          if (Array.isArray(c)) {
            return c
              .map((p) => (p && typeof p === 'object' && 'text' in p ? String((p as { text: unknown }).text) : ''))
              .join(' ');
          }
        }
        return '';
      })
      .join('\n');
  }
  return '';
}

export function createSimulationModelsForSpec(
  businessSpec: BusinessSpecification,
  goal?: string
) {
  const colors = businessSpec.brandColors ?? [];
  const primary = colors[1] ?? colors[0] ?? '#3B2314';
  const secondary = colors[2] ?? '#B85D3B';
  const accent = colors[3] ?? '#6B705C';
  const background = colors[0] ?? '#FBF7F0';
  const surface = '#FFFFFF';
  const textPrimary = colors[4] ?? '#2B2623';
  const textSecondary = '#5C524C';

  const customerIntro = sanitizeCustomerCopy(businessSpec);
  const rawPages =
    businessSpec.pagesRequested.length > 0 ? businessSpec.pagesRequested : ['/'];
  const normalizedRoutes = rawPages.map((r) =>
    r === 'home' || r === '/' ? '/' : r.startsWith('/') ? r : `/${slugify(r)}`
  );

  const pageStructure: DesignSpecification['pageStructure'] = normalizedRoutes.map((route) => {
    const label =
      route === '/'
        ? 'Home'
        : route
            .replace(/^\//, '')
            .split('-')
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
            .join(' ');
    if (route === '/') {
      return {
        route: '/',
        title: `${businessSpec.businessName} — Home`,
        sections: [
          {
            name: 'Hero',
            purpose: 'Introduce the business',
            contentSummary: businessSpec.tagline ?? customerIntro,
          },
          {
            name: 'Featured Offerings',
            purpose: 'Showcase primary products or services',
            contentSummary: businessSpec.productsOrServices.map((p) => p.name).join(', '),
          },
          {
            name: 'Brand Philosophy',
            purpose: 'Share craft and identity',
            contentSummary: customerIntro,
          },
        ],
      };
    }
    return {
      route,
      title: `${label} — ${businessSpec.businessName}`,
      sections: [
        {
          name: label,
          purpose: `Present ${label} for ${businessSpec.businessName}`,
          contentSummary: customerIntro,
        },
      ],
    };
  });

  const designSpec: DesignSpecification = {
    version: 1,
    designDirection: `Bespoke editorial experience tailored for ${businessSpec.businessName} (${businessSpec.industry}).`,
    brandInterpretation: customerIntro,
    businessIdentity: {
      businessName: businessSpec.businessName,
      category: businessSpec.industry,
      brandPositioning: customerIntro,
      uniqueDifferentiators: ['Small-batch craft', 'Curated seasonal selection'],
      brandPersonality: businessSpec.brandTone.split(',').map((s) => s.trim()).filter(Boolean),
      facts: [
        { field: 'businessName', value: businessSpec.businessName, provenance: 'owner_confirmed' },
        {
          field: 'address',
          value: businessSpec.contactInfo?.address ?? null,
          provenance: businessSpec.contactInfo?.address ? 'owner_confirmed' : 'unknown',
        },
      ],
    },
    motionSpecification: {
      enabled: true,
      useGsap: false,
      motionPrinciples: ['Subtle entrance transitions', 'Restrained interaction feedback'],
      entranceAnimations: ['Gentle fade-in on hero'],
      scrollAnimations: [],
      hoverInteractions: ['Subtle card border & elevation shift'],
      timing: '220ms',
      easing: 'ease-out',
      reducedMotionBehavior: 'Disable transitions under prefers-reduced-motion: reduce',
    },
    colorTokens: {
      primary,
      secondary,
      accent,
      background,
      surface,
      textPrimary,
      textSecondary,
    },
    typography: {
      headingFont: 'Georgia, serif',
      bodyFont: 'system-ui, -apple-system, sans-serif',
      scale: { h1: '2.75rem', h2: '1.75rem', body: '1rem' },
    },
    spacingSystem: {
      unit: '8px',
      sectionPadding: '56px 24px',
      containerMaxWidth: '1120px',
    },
    pageStructure,
    componentSpecifications: [
      { name: 'SiteHeader', purpose: 'Responsive site navigation', props: ['routes'], behavior: 'Navigates between routes' },
      { name: 'OfferingCard', purpose: 'Display product or service', props: ['name', 'description', 'price'], behavior: 'Hover elevation' },
      { name: 'EnquiryForm', purpose: 'Customer enquiry form', props: ['onSubmit'], behavior: 'Accessible validation' },
    ],
    responsiveRules: ['Single-column stack below 768px', 'No horizontal overflow at 375px'],
    interactionRequirements: ['Working navigation across all requested routes', 'Accessible enquiry form submission'],
    accessibilityRequirements: ['Semantic landmarks (header, nav, main, footer)', 'Form labels and focus-visible'],
    sourceReferences: [goal ?? 'API simulation request'],
    assumptions: ['Omitted address, phone, email, and hours remain undisclosed until confirmed.'],
  };

  const css = `:root{--p:${primary};--s:${secondary};--a:${accent};--bg:${background};--sf:${surface};--tp:${textPrimary};--ts:${textSecondary}}*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--tp);line-height:1.6}h1,h2,h3{font-family:Georgia,serif;color:var(--p);margin-top:0}.container{max-width:1120px;margin:0 auto;padding:0 24px}header.site-header{background:var(--sf);border-bottom:1px solid #e5ddd3}nav{display:flex;gap:18px;flex-wrap:wrap;padding:16px 0;align-items:center}nav a{color:var(--p);text-decoration:none;font-weight:600}nav a:hover{color:var(--s)}section{padding:56px 24px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px}.offering-card{background:var(--sf);border:1px solid #e5ddd3;border-radius:10px;padding:20px;transition:transform .2s}.price{color:var(--p);font-weight:700}.cta-link{display:inline-block;margin-top:12px;padding:10px 18px;background:var(--p);color:var(--sf);border-radius:8px;text-decoration:none;font-weight:600}form.enquiry-form{display:grid;gap:12px;max-width:480px}label{font-weight:600;display:block;margin-bottom:4px}input,textarea{width:100%;padding:10px 12px;border:1px solid #d4c6b8;border-radius:6px;font:inherit}button[type=submit]{background:var(--p);color:var(--sf);border:none;padding:10px 18px;border-radius:8px;font-weight:600;cursor:pointer}footer{border-top:1px solid #e5ddd3;padding:28px 24px;color:var(--ts)}:focus-visible{outline:3px solid var(--s);outline-offset:2px}@media(prefers-reduced-motion:reduce){.offering-card{transition:none}}@media(max-width:768px){section{padding:36px 16px}}`;

  const navLinks = pageStructure
    .map((p) => {
      const label = p.route === '/' ? 'Home' : p.title.split(' — ')[0];
      return `<a href="${p.route}">${escapeHtml(label ?? 'Page')}</a>`;
    })
    .join('');

  const allOfferingsHtml = businessSpec.productsOrServices
    .map(
      (item) => `<article class="offering-card"><h3>${escapeHtml(item.name)}</h3>${
        item.price ? `<p class="price">${escapeHtml(item.price)}</p>` : ''
      }<p>${escapeHtml(item.description)}</p></article>`
    )
    .join('');

  const celebrationOfferings = businessSpec.productsOrServices.filter((p) =>
    /cake|celebration|dessert|gift|tart/i.test(`${p.name} ${p.description}`)
  );
  const celebrationHtml = (celebrationOfferings.length > 0
    ? celebrationOfferings
    : businessSpec.productsOrServices.slice(-1)
  )
    .map(
      (item) => `<article class="offering-card"><h3>${escapeHtml(item.name)}</h3>${
        item.price ? `<p class="price">${escapeHtml(item.price)}</p>` : ''
      }<p>${escapeHtml(item.description)}</p></article>`
    )
    .join('');

  const contactLine = [
    businessSpec.contactInfo?.address,
    businessSpec.contactInfo?.phone,
    businessSpec.contactInfo?.email,
    businessSpec.contactInfo?.hours,
  ]
    .filter(Boolean)
    .join(' • ');

  const wrapPage = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <link rel="icon" href="data:," />
  <link rel="stylesheet" href="/styles.css" />
</head>
<body>
  <header class="site-header"><div class="container"><nav aria-label="Primary">${navLinks}</nav></div></header>
  <main><div class="container">${body}</div></main>
  <footer><div class="container"><p>${escapeHtml(businessSpec.businessName)}${contactLine ? ` • ${escapeHtml(contactLine)}` : ''}</p></div></footer>
  <script src="/app.js" defer></script>
</body>
</html>`;

  const serverSource = `import http from 'node:http';import fs from 'node:fs';import path from 'node:path';
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8'};
http.createServer((req,res)=>{const u=(req.url||'/').split('?')[0];if(u==='/favicon.ico'){res.writeHead(204);res.end();return;}let fp=u==='/'?'./index.html':'.'+u;if(!path.extname(fp))fp+='.html';if(fs.existsSync(fp)&&fs.statSync(fp).isFile()){res.writeHead(200,{'Content-Type':MIME[path.extname(fp)]||'application/octet-stream'});res.end(fs.readFileSync(fp));}else{res.writeHead(404);res.end('Not found');}}).listen(3000,'0.0.0.0');`;

  const fileMap: Record<string, string> = {
    'styles.css': css,
    'app.js': `document.addEventListener('DOMContentLoaded',()=>{const f=document.getElementById('enquiry-form');const s=document.getElementById('enquiry-status');if(f&&s){f.addEventListener('submit',(e)=>{e.preventDefault();s.textContent='Demo preview only: no live submission endpoint is configured yet.';f.reset();});}});`,
    'package.json': JSON.stringify(
      { name: slugify(businessSpec.businessName) || 'aakaar-site', private: true, type: 'module', scripts: { build: 'node --check server.mjs && node --check app.js' } },
      null,
      2
    ),
    'server.mjs': serverSource,
  };

  for (const page of pageStructure) {
    const fileName = page.route === '/' ? 'index.html' : `${page.route.replace(/^\//, '')}.html`;
    if (page.route === '/') {
      fileMap[fileName] = wrapPage(
        page.title,
        `<section id="hero"><h1>${escapeHtml(businessSpec.businessName)}</h1><p>${escapeHtml(businessSpec.tagline ?? customerIntro)}</p><a class="cta-link" href="${normalizedRoutes.includes('/menu') ? '/menu' : '#featured-offerings'}">Explore Offerings</a></section>
        <section id="featured-offerings"><h2>Featured Offerings</h2><div class="grid">${allOfferingsHtml}</div></section>
        <section id="brand-philosophy"><h2>Brand Philosophy</h2><p>${escapeHtml(customerIntro)}</p></section>`
      );
    } else if (page.route === '/our-story') {
      fileMap[fileName] = wrapPage(
        page.title,
        `<section id="our-story"><h1>Our Story</h1><p>${escapeHtml(customerIntro)}</p><p>Every item at ${escapeHtml(businessSpec.businessName)} is prepared in small batches with careful attention to ingredients, flavour balance, and tactile presentation.</p></section>`
      );
    } else if (page.route === '/menu') {
      fileMap[fileName] = wrapPage(
        page.title,
        `<section id="menu"><h1>Menu</h1><p>Curated daily bakes and seasonal offerings from ${escapeHtml(businessSpec.businessName)}.</p><div class="grid">${allOfferingsHtml}</div></section>`
      );
    } else if (page.route === '/celebration-cakes') {
      fileMap[fileName] = wrapPage(
        page.title,
        `<section id="celebration-cakes"><h1>Celebration Cakes &amp; Gifting</h1><p>Thoughtfully finished cakes and dessert boxes crafted for gatherings and meaningful occasions.</p><div class="grid">${celebrationHtml}</div><a class="cta-link" href="${normalizedRoutes.includes('/contact') ? '/contact' : '/'}">Enquire About Custom Orders</a></section>`
      );
    } else if (page.route === '/contact') {
      fileMap[fileName] = wrapPage(
        page.title,
        `<section id="contact"><h1>Contact</h1><p>${escapeHtml(contactLine || `${businessSpec.businessName} — Street address, phone number, email, and opening hours have not been published yet.`)}</p><form id="enquiry-form" class="enquiry-form"><label for="enq-name">Name</label><input id="enq-name" type="text" required /><label for="enq-email">Email</label><input id="enq-email" type="email" required /><label for="enq-notes">Order or Enquiry Details</label><textarea id="enq-notes" rows="3"></textarea><button type="submit">Send Enquiry (Demo)</button><p id="enquiry-status" role="status" aria-live="polite"></p></form></section>`
      );
    } else {
      const slug = page.route.replace(/^\//, '');
      const heading = page.title.split(' — ')[0] ?? slug;
      fileMap[fileName] = wrapPage(
        page.title,
        `<section id="${escapeHtml(slug)}"><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(customerIntro)}</p></section>`
      );
    }
  }

  let builderStep = 0;
  return {
    orchestrator: new MockLanguageModelV1({
      doGenerate: async (opts) => {
        const prompt = extractPromptText(opts.prompt);
        const hasDesign = /Has Design Specification:\s*true/i.test(prompt);
        const hasBuild = /Has Build\/Preview:\s*true/i.test(prompt);
        const qaFailed = /Last QA Report:\s*status=failed/i.test(prompt);

        const decision = qaFailed
          ? {
              decision: 'request_repair',
              agent: 'builder',
              task: 'Repair failed QA assertions in website files and server',
              reason: 'Simulation triage: QA reported failures requiring Builder repair.',
            }
          : !hasDesign
            ? {
                decision: 'delegate',
                agent: 'designer',
                task: `Design bespoke website for ${businessSpec.businessName}`,
                reason: 'Explicit simulation mode: create DesignSpecification first.',
              }
            : !hasBuild
              ? {
                  decision: 'delegate',
                  agent: 'builder',
                  task: `Build ${businessSpec.businessName} website`,
                  reason: 'DesignSpecification exists; build website next.',
                }
              : {
                  decision: 'delegate',
                  agent: 'qa',
                  task: `Verify ${businessSpec.businessName} with Playwright`,
                  reason: 'Build ready for QA verification.',
                };

        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 80, completionTokens: 40 },
          text: JSON.stringify(decision),
        };
      },
    }),
    designer: new MockLanguageModelV1({
      doGenerate: async () => ({
        rawCall: { rawPrompt: null, rawSettings: {} },
        finishReason: 'stop',
        usage: { promptTokens: 150, completionTokens: 300 },
        text: JSON.stringify(designSpec),
      }),
    }),
    builder: new MockLanguageModelV1({
      doGenerate: async (opts) => {
        builderStep++;
        const prompt = extractPromptText(opts.prompt);
        const isRepair = /REPAIR INSTRUCTIONS:/i.test(prompt);

        if (builderStep === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'tool-calls',
            usage: { promptTokens: 250, completionTokens: 450 },
            toolCalls: [
              ...Object.entries(fileMap).map(([filePath, content], idx) => ({
                toolCallType: 'function' as const,
                toolCallId: `sim_w_${idx}`,
                toolName: 'write_file',
                args: JSON.stringify({ path: filePath, content }),
              })),
              { toolCallType: 'function' as const, toolCallId: 'sim_bld', toolName: 'run_build', args: '{}' },
              { toolCallType: 'function' as const, toolCallId: 'sim_prv', toolName: 'publish_preview', args: '{}' },
            ],
          };
        }

        if (isRepair && builderStep % 2 === 1) {
          return {
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'tool-calls',
            usage: { promptTokens: 200, completionTokens: 250 },
            toolCalls: [
              {
                toolCallType: 'function' as const,
                toolCallId: `sim_rep_${builderStep}`,
                toolName: 'write_file',
                args: JSON.stringify({ path: 'server.mjs', content: serverSource }),
              },
              { toolCallType: 'function' as const, toolCallId: `sim_rep_bld_${builderStep}`, toolName: 'run_build', args: '{}' },
            ],
          };
        }

        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 100, completionTokens: 100 },
          text: JSON.stringify({
            filesCreated: isRepair ? [] : Object.keys(fileMap),
            filesModified: isRepair ? ['server.mjs'] : [],
            dependenciesAdded: [],
            buildResult: { success: true, exitCode: 0, summary: isRepair ? 'Repaired simulated website.' : 'Built simulated website cleanly.' },
            errorsEncountered: [],
            remainingWork: [],
            previewInfo: { status: 'running', port: 3000 },
            implementationManifest: {
              requiredPages: pageStructure.map((p) => p.route),
              implementedPages: pageStructure.map((p) => p.route),
              requiredSections: pageStructure.flatMap((p) => p.sections.map((s) => s.name)),
              implementedSections: pageStructure.flatMap((p) => p.sections.map((s) => s.name)),
              requiredComponents: ['SiteHeader', 'OfferingCard', 'EnquiryForm'],
              implementedComponents: ['SiteHeader', 'OfferingCard', 'EnquiryForm'],
              requiredInteractions: designSpec.interactionRequirements,
              implementedInteractions: designSpec.interactionRequirements,
              designTokensUsed: designSpec.colorTokens,
              outstandingRequirements: [],
            },
          }),
        };
      },
    }),
    qa: new MockLanguageModelV1({
      doGenerate: async (opts) => {
        const prompt = extractPromptText(opts.prompt);
        const browserFailed = /"status":\s*"failed"/i.test(prompt);
        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: 'stop',
          usage: { promptTokens: 90, completionTokens: 60 },
          text: JSON.stringify({
            status: browserFailed ? 'failed' : 'passed',
            summary: browserFailed
              ? `Simulated QA evaluation confirmed browser failures for ${businessSpec.businessName}.`
              : `Simulated QA evaluation confirmed passing browser evidence for ${businessSpec.businessName}.`,
            issues: [],
            checksRun: ['browser_evidence_review'],
          }),
        };
      },
    }),
  };
}
