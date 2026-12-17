import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV1 } from 'ai/test';
import {
  BusinessSpecification,
  DEFAULT_LIMITS,
  DesignSpecification,
  DesignSpecificationSchema,
} from '@aakaar/shared';
import {
  FilesystemObjectStorageAdapter,
  InMemoryAakaarRepository,
} from '../../packages/database/src/index.js';
import { createDefaultToolRegistry } from '../../packages/tools/src/index.js';
import type { BrowserController } from '../../packages/tools/src/index.js';
import { GenerationWorkflowRunner } from '../../packages/workflow/src/index.js';

const tempDirs: string[] = [];

async function makeTempDir(prefix = 'aakaar-post-audit-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

const MORROW_CRUMB_STAGE7_SPEC: BusinessSpecification = {
  businessName: 'Morrow & Crumb',
  industry: 'Bakery',
  tagline: 'Thoughtfully made. Beautifully shared.',
  description: 'Contemporary artisan bakery in Mysuru, Karnataka, India.',
  targetAudience: 'Quality-conscious everyday customers and celebration buyers.',
  brandTone: 'Warm, contemporary, refined, approachable.',
  productsOrServices: [
    { name: 'Country Sourdough', description: 'Naturally leavened loaf', price: 'INR 320' },
    { name: 'Butter Croissant', description: 'Layered pastry', price: 'INR 150' },
  ],
  pagesRequested: ['/', '/our-story', '/menu', '/celebration-cakes', '/contact'],
  contactInfo: { address: 'Mysuru, Karnataka, India' },
  brandColors: ['#FBF7F0', '#3B2314', '#B85D3B', '#6B705C', '#2B2623'],
  onboardingMetadata: { fixtureId: 'fixture_morrow_crumb_001', isRealBusiness: false },
  brandIdentity: { positioning: 'Contemporary artisan bakery', pricePositioning: 'Mid-premium' },
  motionPreferences: { enabled: true, intensity: 'subtle', reducedMotionSupport: true },
  displayRules: { doNotInventContactDetails: true, doNotInventOpeningHours: true },
};

const FULL_DESIGN_SPEC: DesignSpecification = {
  version: 1,
  designDirection: 'Warm editorial artisan bakery',
  brandInterpretation: 'Small-batch craftsmanship',
  businessIdentity: {
    businessName: 'Morrow & Crumb',
    category: 'Bakery',
    brandPositioning: 'Contemporary artisan bakery',
    uniqueDifferentiators: ['Small-batch production', 'Seasonal offerings'],
    brandPersonality: ['warm', 'refined'],
    facts: [
      { field: 'businessName', value: 'Morrow & Crumb', provenance: 'owner_confirmed' },
      { field: 'streetAddress', value: null, provenance: 'unknown', note: 'Not supplied' },
    ],
  },
  audienceProfile: {
    primaryAudience: 'Quality-conscious everyday customers',
    secondaryAudience: 'Celebration and gifting buyers',
    needs: ['Discover fresh baked goods'],
    expectations: ['Clear product information'],
    mainConversionObjective: 'Explore products and submit custom order enquiry',
  },
  customerJourney: {
    entryPoints: ['/'],
    visitorPriorities: ['Products', 'Story', 'Enquiry'],
    navigationFlow: ['/ -> /menu -> /celebration-cakes -> /contact'],
    primaryConversionPath: 'Home -> Menu -> Contact Enquiry',
    secondaryConversionPaths: ['Home -> Celebration Cakes -> Contact Enquiry'],
  },
  motionSpecification: {
    enabled: true,
    useGsap: false,
    motionPrinciples: ['Restrained editorial pacing'],
    entranceAnimations: ['Subtle fade-up on hero'],
    scrollAnimations: ['Gentle section reveal'],
    hoverInteractions: ['Card elevation'],
    timing: '250ms',
    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    reducedMotionBehavior: 'Disable transforms under prefers-reduced-motion: reduce',
  },
  assetUsage: {
    uploadedLogoKey: null,
    uploadedImageKeys: [],
    wordmarkDirection: 'Editorial serif wordmark',
    placeholderStrategy: 'Explicit designed placeholders',
  },
  contentSpecification: {
    tone: ['warm', 'concise'],
    writingStyle: 'Editorial storytelling',
    avoidClaims: ['fabricated awards', 'fake testimonials'],
  },
  builderInstructions: {
    requiredRoutes: ['/', '/our-story', '/menu', '/celebration-cakes', '/contact'],
    requiredComponents: ['SiteHeader', 'ProductCard', 'EnquiryForm'],
    approvedDependencies: [],
    implementationNotes: ['Use semantic HTML and reduced-motion media query'],
  },
  unresolvedQuestions: {
    missingInformation: ['Street address', 'Phone', 'Email', 'Opening hours'],
    assumptions: ['Enquiry form discloses demo mode'],
    decisionsRequiringConfirmation: ['Confirm street address before launch'],
  },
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
    {
      route: '/',
      title: 'Home',
      sections: [{ name: 'Hero', purpose: 'Intro', contentSummary: 'Morrow & Crumb' }],
    },
  ],
  componentSpecifications: [
    { name: 'SiteHeader', purpose: 'Nav', props: [], behavior: 'Responsive' },
  ],
  responsiveRules: ['Mobile stack below 768px'],
  interactionRequirements: ['Navigation links'],
  accessibilityRequirements: ['Landmarks'],
  sourceReferences: ['fixture_morrow_crumb_001'],
  assumptions: [],
};

describe('Post-Audit Architecture Corrections', () => {
  it('Objective 1 & 6: executes normal generation in exactly 4 model calls (1 per unit) and tracks provider/modelCalls', async () => {
    const repo = new InMemoryAakaarRepository();
    const storageDir = await makeTempDir();
    const storage = new FilesystemObjectStorageAdapter(storageDir);
    const project = await repo.createProject({
      id: 'business_morrow_crumb_001',
      name: 'Morrow & Crumb',
      businessSpec: MORROW_CRUMB_STAGE7_SPEC,
    });
    const generation = await repo.createGeneration({
      projectId: project.id,
      goal: 'Create Morrow & Crumb storefront',
    });

    const callCounts = { orchestrator: 0, designer: 0, builder: 0, qa: 0 };
    const runner = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: createDefaultToolRegistry(),
      storage,
      models: {
        orchestrator: new MockLanguageModelV1({
          doGenerate: async () => {
            callCounts.orchestrator++;
            return {
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 50, completionTokens: 25 },
              text: JSON.stringify({
                decision: 'delegate',
                agent: 'designer',
                task: 'Design Morrow & Crumb',
                reason: 'No DesignSpecification exists yet.',
              }),
            };
          },
        }),
        designer: new MockLanguageModelV1({
          doGenerate: async () => {
            callCounts.designer++;
            return {
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 100, completionTokens: 200 },
              text: JSON.stringify(FULL_DESIGN_SPEC),
            };
          },
        }),
        builder: new MockLanguageModelV1({
          doGenerate: async () => {
            callCounts.builder++;
            return {
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 120, completionTokens: 150 },
              text: JSON.stringify({
                filesCreated: ['index.html'],
                filesModified: [],
                dependenciesAdded: [],
                buildResult: { success: true, exitCode: 0, summary: 'Built' },
                errorsEncountered: [],
                remainingWork: [],
                previewInfo: { status: 'running', port: 3000, url: 'http://127.0.0.1:3000' },
              }),
            };
          },
        }),
        qa: new MockLanguageModelV1({
          doGenerate: async () => {
            callCounts.qa++;
            return {
              rawCall: { rawPrompt: null, rawSettings: {} },
              finishReason: 'stop',
              usage: { promptTokens: 80, completionTokens: 40 },
              text: JSON.stringify({
                status: 'passed',
                summary: 'Evaluated evidence and passed.',
                issues: [],
                checksRun: ['browser_evidence_review'],
              }),
            };
          },
        }),
      },
    });

    const finalGen = await runner.run({
      generationId: generation.id,
      projectId: project.id,
      goal: 'Create Morrow & Crumb storefront',
    });

    expect(finalGen.status).toBe('completed');
    expect(finalGen.goal).toBe('Create Morrow & Crumb storefront');
    expect(callCounts).toEqual({ orchestrator: 1, designer: 1, builder: 1, qa: 1 });
    const runs = await repo.listAgentRuns(generation.id);
    const totalNormalCalls = runs
      .filter((r) => !r.isRepair)
      .reduce((acc, r) => acc + (r.modelCalls ?? 1), 0);
    expect(totalNormalCalls).toBe(DEFAULT_LIMITS.NORMAL_MODEL_CALL_BUDGET);
    expect(runs.every((r) => r.provider === 'mock')).toBe(true);
  });

  it('Objective 2: separates deterministic browser evidence from QA Agent reasoning and prevents masking failures', async () => {
    const repo = new InMemoryAakaarRepository();
    const storageDir = await makeTempDir();
    const storage = new FilesystemObjectStorageAdapter(storageDir);
    const project = await repo.createProject({
      name: 'QA Separation Test',
      businessSpec: MORROW_CRUMB_STAGE7_SPEC,
    });
    const generation = await repo.createGeneration({ projectId: project.id, maxRepairAttempts: 0 });
    await repo.saveDesignSpecification(generation.id, FULL_DESIGN_SPEC);

    const fakeBrowser: BrowserController = {
      open: async () => ({ status: 'open' }),
      navigate: async () => ({ url: 'http://127.0.0.1:3000', title: 'Test', statusCode: 200 }),
      screenshot: async () => ({ path: '/tmp/a.png', width: 1280, height: 800 }),
      getConsoleLogs: async () => [],
      inspectPage: async () => ({
        url: 'http://127.0.0.1:3000',
        title: 'Test',
        headings: ['Hi'],
        linkCount: 1,
        formCount: 0,
        buttonCount: 0,
        imageCount: 0,
        brokenImages: 0,
        bodyTextLength: 50,
      }),
      checkResponsiveViewport: async (width, height) => ({
        width,
        height,
        hasHorizontalOverflow: false,
        scrollWidth: width,
        clientWidth: width,
      }),
      runSmokeTest: async () => ({ passed: true, checks: [] }),
      runFullBrowserQA: async () => ({
        status: 'failed',
        executionMode: 'real_browser',
        browserName: 'chromium',
        browserVersion: '159.0',
        pagesTested: ['/'],
        failedAssertions: ['Broken link /menu'],
        summary: 'Browser QA detected broken /menu link',
        issues: [
          {
            severity: 'high',
            category: 'functionality',
            description: 'Broken link /menu',
            affected_page: '/menu',
            suggested_fix: 'Add menu.html',
          },
        ],
        checksRun: ['navigation_and_status'],
      }),
      close: async () => {},
    };

    const runner = new GenerationWorkflowRunner({
      repository: repo,
      toolRegistry: createDefaultToolRegistry(),
      browserController: fakeBrowser,
      storage,
      models: {
        orchestrator: new MockLanguageModelV1({
          doGenerate: async () => ({
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'stop',
            usage: { promptTokens: 1, completionTokens: 1 },
            text: JSON.stringify({ decision: 'delegate', agent: 'builder', reason: 'Spec exists' }),
          }),
        }),
        designer: new MockLanguageModelV1({
          doGenerate: async () => ({ rawCall: { rawPrompt: null, rawSettings: {} }, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 }, text: '{}' }),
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
              buildResult: { success: true, exitCode: 0, summary: 'ok' },
              errorsEncountered: [],
              remainingWork: [],
              previewInfo: { status: 'running', port: 3000, url: 'http://127.0.0.1:3000' },
            }),
          }),
        }),
        // Even if QA LLM tries to return 'passed', deterministic browserEvidence failure cannot be masked!
        qa: new MockLanguageModelV1({
          doGenerate: async () => ({
            rawCall: { rawPrompt: null, rawSettings: {} },
            finishReason: 'stop',
            usage: { promptTokens: 1, completionTokens: 1 },
            text: JSON.stringify({ status: 'passed', summary: 'LLM thought it passed', issues: [], checksRun: [] }),
          }),
        }),
      },
    });

    const finalGen = await runner.run({ generationId: generation.id, projectId: project.id });
    expect(finalGen.status).toBe('failed');
    const savedQa = await repo.getQAReport(generation.id);
    expect(savedQa?.status).toBe('failed');
    expect(savedQa?.executionMode).toBe('real_browser');
    const artifacts = await repo.listFileArtifacts(generation.id);
    expect(artifacts.some((a) => a.path === 'metadata/browser-qa-evidence.json')).toBe(true);
    expect(artifacts.some((a) => a.path === 'metadata/qa-report.json')).toBe(true);
  });

  it('Objective 3 & 4: validates extended DesignSpecificationSchema and safe Stage 7 BusinessSpecification updates', async () => {
    const parsed = DesignSpecificationSchema.parse(FULL_DESIGN_SPEC);
    expect(parsed.motionSpecification?.reducedMotionBehavior).toContain('prefers-reduced-motion');
    expect(parsed.businessIdentity?.facts[1]?.provenance).toBe('unknown');

    const repo = new InMemoryAakaarRepository();
    const project = await repo.createProject({
      id: 'business_morrow_crumb_001',
      name: 'Morrow & Crumb',
      businessSpec: MORROW_CRUMB_STAGE7_SPEC,
    });
    const updated = await repo.updateProjectBusinessSpec(project.id, {
      contactInfo: { email: 'hello@morrowcrumb.example' },
    });
    expect(updated.businessSpec.contactInfo?.address).toBe('Mysuru, Karnataka, India');
    expect(updated.businessSpec.contactInfo?.email).toBe('hello@morrowcrumb.example');
    expect(updated.businessSpec.onboardingMetadata?.fixtureId).toBe('fixture_morrow_crumb_001');
  });
});
