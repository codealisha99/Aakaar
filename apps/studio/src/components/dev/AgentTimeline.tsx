import type { AgentRunView, ToolInvocationView, WorkflowTransitionView } from '../../lib/inspector-types';
import { Panel, StatusPill } from './bits';
import { formatDuration, humanize, statusTone } from './format';

function Json({ value }: { value: unknown }) {
  return <pre className="dv-code">{JSON.stringify(value ?? {}, null, 2)}</pre>;
}

/** The workflow's status changes, in order: the path this generation actually took. */
export function WorkflowTrail({ transitions }: { transitions: WorkflowTransitionView[] }) {
  if (transitions.length === 0) return null;
  return (
    <ol className="dv-trail" aria-label="Workflow transitions">
      {transitions.map((t) => (
        <li key={t.id} data-tone={statusTone(t.toStatus)} title={t.reason ?? undefined}>
          <span>{humanize(t.toStatus)}</span>
          <time dateTime={t.timestamp}>{new Date(t.timestamp).toLocaleTimeString()}</time>
        </li>
      ))}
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
        <div className="dv-empty">
          <p>No agent runs recorded yet.</p>
        </div>
      ) : (
        <ol className="dv-runs">
          {runs.map((run) => {
            const linked = tools.filter((t) => t.agentRunId === run.id);
            const share = Math.max(2, ((run.durationMs ?? 0) / longest) * 100);
            return (
              <li key={run.id} data-role={run.agentRole}>
                <details className="dv-run">
                  <summary>
                    <span className="dv-run-role">{humanize(run.agentRole)}</span>
                    <span className="dv-run-title">{run.decisionSummary ?? humanize(run.status)}</span>
                    <span className="dv-run-bar" aria-hidden="true">
                      <i style={{ width: `${share}%` }} />
                    </span>
                    <span className="dv-run-meta">
                      {formatDuration(run.durationMs)} · {linked.length} tool {linked.length === 1 ? 'call' : 'calls'}
                    </span>
                    <StatusPill status={run.status} live />
                  </summary>
                  <div className="dv-run-body">
                    <p className="dv-kv">
                      Model <code>{run.modelId}</code> <span>({run.executionMode})</span>
                    </p>
                    {run.error && <div className="dv-callout" data-tone="bad">{run.error}</div>}
                    <div className="dv-run-io">
                      <div>
                        <h4>Input</h4>
                        <Json value={run.inputSummary} />
                      </div>
                      <div>
                        <h4>Structured output</h4>
                        <Json value={run.outputSummary} />
                      </div>
                    </div>
                    {linked.length > 0 && (
                      <>
                        <h4>Tool calls</h4>
                        <ul className="dv-tools">
                          {linked.map((tc) => (
                            <li key={tc.id} data-tone={statusTone(tc.status)}>
                              <div>
                                <code>{tc.toolName}</code>
                                <span>{humanize(tc.status)}</span>
                                <span>{formatDuration(tc.durationMs)}</span>
                              </div>
                              <code className="dv-tool-args">{JSON.stringify(tc.inputArguments)}</code>
                              {tc.error && <p className="dv-tool-err">{tc.error}</p>}
                            </li>
                          ))}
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
