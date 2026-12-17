import type { GenerationInspectionPayload } from '../../lib/inspector-types';
import { Panel, StatusPill } from './bits';

const SEVERITY_ORDER = ['critical', 'high', 'major', 'medium', 'minor', 'low'];
const rank = (s: string) => {
  const i = SEVERITY_ORDER.indexOf(s.toLowerCase());
  return i === -1 ? SEVERITY_ORDER.length : i;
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
        <p className="dv-note">
          Simulation mode: Playwright checks run against the real Docker preview, but this summary comes from a deterministic mocked model.
        </p>
      )}
      {!report ? (
        <div className="dv-empty">
          <p>No QA report recorded yet.</p>
        </div>
      ) : (
        <>
          <p className="dv-qa-summary">{report.summary}</p>
          {report.checksRun && report.checksRun.length > 0 && (
            <ul className="dv-checks" aria-label="Checks run">
              {report.checksRun.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          {issues.length === 0 ? (
            <p className="dv-qa-clean">No issues found.</p>
          ) : (
            <ul className="dv-issues">
              {issues.map((iss, i) => (
                <li key={i} data-severity={iss.severity.toLowerCase()}>
                  <div className="dv-issue-head">
                    <span className="dv-sev">{iss.severity}</span>
                    <span>{iss.category}</span>
                    <code>{iss.affected_page}</code>
                  </div>
                  <p>{iss.description}</p>
                  <p className="dv-issue-fix">Suggested fix: {iss.suggested_fix}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}
