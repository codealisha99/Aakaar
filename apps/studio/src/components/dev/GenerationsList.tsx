import Link from 'next/link';
import type { GenerationListItem } from '../../lib/inspector-types';
import { CopyButton, Stats, StatusPill, Tag } from './bits';
import { dvButton } from './classes';
import { formatRelative, shortId, statusTone } from './format';

export function GenerationsSummary({ generations }: { generations: GenerationListItem[] }) {
  const count = (tone: string) => generations.filter((g) => statusTone(g.status) === tone).length;
  return (
    <Stats
      stats={[
        { label: 'Generations', value: generations.length },
        { label: 'Completed', value: count('ok'), tone: 'ok' },
        { label: 'In progress', value: count('busy'), tone: 'busy' },
        { label: 'Failed', value: count('bad'), tone: 'bad' },
      ]}
    />
  );
}

export function GenerationsList({ generations }: { generations: GenerationListItem[] }) {
  return (
    <ul className="-mx-5 -mb-5">
      {generations.map((gen) => (
        <li
          key={gen.id}
          className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 border-t border-dv-line px-5 py-3.5 transition-colors duration-200 hover:bg-white/[0.025] max-[760px]:grid-cols-[1fr_auto]"
        >
          <div>
            <Link href={`/generations/${gen.id}`} className="text-[15.5px] font-[650] hover:text-marigold">
              {gen.projectName}
            </Link>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-dv-muted">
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
          <div className="flex gap-1.5 max-[760px]:col-span-full">
            <Link href={`/sites/${gen.id}`} className={dvButton('ghost', 'sm')}>
              Customer view
            </Link>
            <Link href={`/generations/${gen.id}`} className={dvButton('default', 'sm')}>
              Inspect
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
