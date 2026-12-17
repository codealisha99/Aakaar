import type { GenerationInspectionPayload } from '../../lib/inspector-types';
import { cx } from '../ui';
import { Panel, StatusPill } from './bits';
import { empty, note } from './classes';

const SEVERITY_ORDER = ['critical', 'high', 'major', 'medium', 'minor', 'low'];
const rank = (s: string) => {
  const i = SEVERITY_ORDER.indexOf(s.toLowerCase());
  return i === -1 ? SEVERITY_ORDER.length : i;
};

/** Sets --sev, which the issue's left edge and severity label use. */
const severityColour = (s: string) => {
  const sev = s.toLowerCase();
  if (sev === 'critical' || sev === 'high' || sev === 'major') return '[--sev:var(--color-dv-bad)]';
  if (sev === 'medium') return '[--sev:var(--color-marigold)]';
  return '[--sev:var(--color-dv-muted)]';
};

interface Props {
  report: GenerationInspectionPayload['qaReport'];
  isSimulation: boolean;
}

export function QaPanel({ report, isSimulation }: Props) {
  const issues = report ? [...report.issues].sort((a, b) => rank(a.severity) - rank(b.severity)) : [];
  return (
    <Panel title="QA results" id="qa" actions={report && <StatusPill status={report.status} />}>
      {isSimulation && (
        <p className={note}>
          Simulation mode: Playwright checks run against the real Docker preview, but this summary comes from a deterministic mocked model.
        </p>
      )}
      {!report ? (
        <div className={empty}>
          <p>No QA report recorded yet.</p>
        </div>
      ) : (
        <>
          <p className="mb-3 max-w-[80ch]">{report.summary}</p>
          {report.checksRun && report.checksRun.length > 0 && (
            <ul className="mb-4 flex flex-wrap gap-1.5" aria-label="Checks run">
              {report.checksRun.map((c) => (
                <li key={c} className="rounded-sm bg-dv-raised px-2 py-0.5 text-xs text-dv-muted">
                  {c}
                </li>
              ))}
            </ul>
          )}
          {issues.length === 0 ? (
            <p className="font-semibold text-dv-ok">No issues found.</p>
          ) : (
            <ul className="grid gap-2">
              {issues.map((iss, i) => (
                <li
                  key={i}
                  className={cx(
                    'rounded-[12px] border border-l-[3px] border-dv-line border-l-(--sev) bg-dv-sunk px-3.5 py-3',
                    severityColour(iss.severity),
                  )}
                >
                  <div className="flex flex-wrap items-baseline gap-2.5 text-[12.5px] text-dv-muted">
                    <span className="font-bold capitalize text-(--sev)">{iss.severity}</span>
                    <span>{iss.category}</span>
                    <code>{iss.affected_page}</code>
                  </div>
                  <p className="mt-1.5">{iss.description}</p>
                  <p className="mt-1.5 text-[13.5px] text-dv-muted">Suggested fix: {iss.suggested_fix}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}
