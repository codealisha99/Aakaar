export interface BuildStep {
  key: string;
  label: string;
  headline: string;
  detail: string;
  /** Generation statuses that belong to this step. */
  statuses: readonly string[];
}

/** Customer-facing build steps, in order. Maps the engine's generation statuses onto them. */
export const BUILD_STEPS: readonly BuildStep[] = [
  {
    key: 'understand',
    label: 'Understanding your business',
    headline: 'Getting to know your business',
    detail: 'Reading your answers and shaping a plan for your site.',
    statuses: ['pending', 'planning'],
  },
  {
    key: 'design',
    label: 'Designing',
    headline: 'Designing your pages',
    detail: 'Choosing the layout, colours and tone that fit your brand.',
    statuses: ['designing'],
  },
  {
    key: 'build',
    label: 'Building',
    headline: 'Building your website',
    detail: 'Writing the pages, sections and content for your site.',
    statuses: ['building'],
  },
  {
    key: 'check',
    label: 'Checking quality',
    headline: 'Checking quality',
    detail: 'Making sure the site looks right and works on every device.',
    statuses: ['testing'],
  },
  {
    key: 'polish',
    label: 'Polishing',
    headline: 'Polishing and repairing',
    detail: 'Fixing anything the checks flagged so the site feels finished.',
    statuses: ['repairing'],
  },
  {
    key: 'ready',
    label: 'Ready',
    headline: 'Your website is ready',
    detail: 'Preview it below, or keep refining it from the panel.',
    statuses: ['completed'],
  },
];

const TERMINAL = new Set(['completed', 'failed']);

export function isTerminalStatus(status: string): boolean {
  return TERMINAL.has(status);
}

/** Index of the step a status belongs to. Unknown in-progress statuses show as the first step. */
export function activeStepIndex(status: string): number {
  const index = BUILD_STEPS.findIndex((step) => step.statuses.includes(status));
  return index === -1 ? 0 : index;
}

export function progressPercent(status: string): number {
  return Math.round((activeStepIndex(status) / (BUILD_STEPS.length - 1)) * 100);
}

export function statusLabel(status: string): string {
  if (status === 'completed') return 'Live';
  if (status === 'failed') return 'Needs attention';
  if (status === 'pending') return 'Queued';
  return 'Building';
}
