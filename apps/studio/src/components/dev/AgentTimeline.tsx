import type { AgentRunView, ToolInvocationView, WorkflowTransitionView } from '../../lib/inspector-types';
import { cx } from '../ui';
import { Panel, StatusPill } from './bits';
import { callout, codeBlock, empty, toneText } from './classes';
import { formatDuration, humanize, statusTone } from './format';

/** Sets --role, which a run's left edge, label and duration bar use. */
const ROLE_COLOUR: Record<string, string> = {
  orchestrator: '[--role:var(--color-marigold)]',
  designer: '[--role:var(--color-dv-pink)]',
  builder: '[--role:var(--color-dv-cool)]',
  qa: '[--role:var(--color-dv-ok)]',
};

const subhead = 'mt-3.5 mb-1.5 text-[12.5px] font-semibold text-dv-muted';

function Json({ value }: { value: unknown }) {
  return <pre className={cx(codeBlock, 'max-h-80')}>{JSON.stringify(value ?? {}, null, 2)}</pre>;
}

/** The workflow's status changes, in order: the path this generation actually took. */
export function WorkflowTrail({ transitions }: { transitions: WorkflowTransitionView[] }) {
  if (transitions.length === 0) return null;
  return (
    <ol className="mb-[18px] flex flex-wrap gap-1.5" aria-label="Workflow transitions">
      {transitions.map((t) => {
        const tone = statusTone(t.toStatus);
        return (
          <li
            key={t.id}
            title={t.reason ?? undefined}
            className={cx(
              'inline-flex items-baseline gap-2 rounded-[8px] border border-dv-line bg-dv-sunk px-2.5 py-[5px] text-[12.5px]',
              // A short connector line between steps.
              'not-first:before:mr-px not-first:before:-ml-[17px] not-first:before:h-px not-first:before:w-2.5 not-first:before:self-center not-first:before:bg-dv-line-strong not-first:before:content-[""]',
            )}
          >
            <span className={tone === 'busy' ? undefined : toneText[tone]}>{humanize(t.toStatus)}</span>
            <time dateTime={t.timestamp} className="text-[11.5px] tabular-nums text-dv-muted">
              {new Date(t.timestamp).toLocaleTimeString()}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

interface Props {
  runs: AgentRunView[];
  tools: ToolInvocationView[];
  transitions: WorkflowTransitionView[];
}

export function AgentTimeline({ runs, tools, transitions }: Props) {
  const longest = Math.max(1, ...runs.map((r) => r.durationMs ?? 0));

  return (
    <Panel title="Agent timeline" id="timeline">
      <WorkflowTrail transitions={transitions} />
      {runs.length === 0 ? (
        <div className={empty}>
          <p>No agent runs recorded yet.</p>
        </div>
      ) : (
        <ol className="grid gap-2">
          {runs.map((run) => {
            const linked = tools.filter((t) => t.agentRunId === run.id);
            const share = Math.max(2, ((run.durationMs ?? 0) / longest) * 100);
            return (
              <li key={run.id} className={ROLE_COLOUR[run.agentRole] ?? '[--role:var(--color-dv-muted)]'}>
                <details className="group/run rounded-[12px] border border-l-[3px] border-dv-line border-l-(--role) bg-dv-sunk">
                  <summary className="grid cursor-pointer list-none grid-cols-[96px_minmax(0,1fr)_minmax(80px,160px)_auto_auto] items-center gap-3.5 px-3.5 py-3 group-open/run:border-b group-open/run:border-dv-line max-[760px]:grid-cols-[1fr_auto] [&::-webkit-details-marker]:hidden">
                    <span className="text-xs font-bold text-(--role)">{humanize(run.agentRole)}</span>
                    <span className="truncate font-[550] max-[760px]:col-span-full max-[760px]:-order-1 max-[760px]:whitespace-normal">
                      {run.decisionSummary ?? humanize(run.status)}
                    </span>
                    <span className="h-1.5 overflow-hidden rounded-sm bg-white/6 max-[760px]:hidden" aria-hidden="true">
                      <i className="block h-full rounded-sm bg-(--role)" style={{ width: `${share}%` }} />
                    </span>
                    <span className="whitespace-nowrap text-[12.5px] tabular-nums text-dv-muted">
                      {formatDuration(run.durationMs)} · {linked.length} tool {linked.length === 1 ? 'call' : 'calls'}
                    </span>
                    <StatusPill status={run.status} live />
                  </summary>
                  <div className="p-3.5 text-[13.5px]">
                    <p>
                      Model <code>{run.modelId}</code> <span className="text-dv-muted">({run.executionMode})</span>
                    </p>
                    {run.error && <div className={callout}>{run.error}</div>}
                    <div className="grid grid-cols-2 gap-3 max-[760px]:grid-cols-1">
                      <div>
                        <h4 className={subhead}>Input</h4>
                        <Json value={run.inputSummary} />
                      </div>
                      <div>
                        <h4 className={subhead}>Structured output</h4>
                        <Json value={run.outputSummary} />
                      </div>
                    </div>
                    {linked.length > 0 && (
                      <>
                        <h4 className={subhead}>Tool calls</h4>
                        <ul className="grid gap-1.5">
                          {linked.map((tc) => {
                            const tone = statusTone(tc.status);
                            return (
                              <li key={tc.id} className="rounded-[8px] border border-dv-line bg-dv-panel px-3 py-2">
                                <div className="flex items-baseline gap-3 text-[13px]">
                                  <code>{tc.toolName}</code>
                                  <span className={cx('text-xs', tone === 'busy' ? 'text-dv-muted' : toneText[tone])}>
                                    {humanize(tc.status)}
                                  </span>
                                  <span className="text-xs text-dv-muted">{formatDuration(tc.durationMs)}</span>
                                </div>
                                <code className="mt-1 block text-[11.5px] text-dv-muted [overflow-wrap:anywhere]">
                                  {JSON.stringify(tc.inputArguments)}
                                </code>
                                {tc.error && <p className="mt-1 text-[12.5px] text-dv-bad">{tc.error}</p>}
                              </li>
                            );
                          })}
                        </ul>
                      </>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
