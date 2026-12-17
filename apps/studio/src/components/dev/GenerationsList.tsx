import Link from 'next/link';
import type { GenerationListItem } from '../../lib/inspector-types';
import { CopyButton, StatusPill, Tag } from './bits';
import { formatRelative, shortId, statusTone } from './format';

export function GenerationsSummary({ generations }: { generations: GenerationListItem[] }) {
  const count = (tone: string) => generations.filter((g) => statusTone(g.status) === tone).length;
  const stats = [
    { label: 'Generations', value: generations.length },
    { label: 'Completed', value: count('ok'), tone: 'ok' },
    { label: 'In progress', value: count('busy'), tone: 'busy' },
    { label: 'Failed', value: count('bad'), tone: 'bad' },
  ];
  return (
    <dl className="dv-stats">
      {stats.map((s) => (
        <div key={s.label} data-tone={s.tone}>
          <dt>{s.label}</dt>
          <dd>{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function GenerationsList({ generations }: { generations: GenerationListItem[] }) {
  return (
    <ul className="dv-gens">
      {generations.map((gen) => (
        <li key={gen.id} className="dv-gen">
          <div className="dv-gen-main">
            <Link href={`/generations/${gen.id}`} className="dv-gen-name">
              {gen.projectName}
            </Link>
            <div className="dv-gen-meta">
              <code title={gen.id}>{shortId(gen.id)}</code>
              <CopyButton text={gen.id} label="Copy ID" />
              <span>{gen.agentRunCount} agent runs</span>
              <Tag tone={gen.executionMode === 'live' ? 'cool' : 'warm'}>
                {gen.executionMode === 'live' ? 'Live' : 'Simulation'}
              </Tag>
              <time dateTime={gen.createdAt} title={new Date(gen.createdAt).toLocaleString()}>
                {formatRelative(gen.createdAt)}
              </time>
            </div>
          </div>
          <StatusPill status={gen.status} live />
          <div className="dv-gen-actions">
            <Link href={`/sites/${gen.id}`} className="dv-btn dv-btn--ghost dv-btn--sm">
              Customer view
            </Link>
            <Link href={`/generations/${gen.id}`} className="dv-btn dv-btn--sm">
              Inspect
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
