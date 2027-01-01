import type { ProcessedFilings } from '../pipeline/types';

interface DataFindingsProps {
  readonly data: ProcessedFilings;
}

export function DataFindings({ data }: DataFindingsProps) {
  return (
    <section id="findings" className="card" aria-labelledby="findings-heading">
      <div className="section-header">
        <div>
          <p className="section-eyebrow">Section 5</p>
          <h2 id="findings-heading" className="section-title">
            Data findings
          </h2>
          <p className="section-subtitle">
            Automated checks run as general rules (unit, duplicate, gap, revision, outlier,
            part-year, timing, and date order) rather than checks on specific IDs.
          </p>
        </div>
        <span className="badge badge-excluded">{data.issues.length} findings</span>
      </div>

      <div className="findings-list">
        {data.issues.map((issue) => (
          <article key={issue.id} className="finding-card">
            <div className="finding-head">
              <h3 className="finding-title">{issue.title}</h3>
              <div className="finding-badges">
                <span className={`badge sev-${issue.severity}`}>{issue.severity}</span>
                <span className={`badge badge-${issue.disposition}`}>{issue.disposition}</span>
              </div>
            </div>

            <dl className="finding-dl">
              <div>
                <dt>What happened</dt>
                <dd>{issue.whatHappened}</dd>
              </div>
              <div>
                <dt>Affected</dt>
                <dd>
                  {issue.affectedYears.length > 0
                    ? issue.affectedYears.map((y) => `FY${y}`).join(', ')
                    : 'Not tied to one FY'}
                  {issue.affectedRecords.length > 0 && (
                    <> · Records: {issue.affectedRecords.join(', ')}</>
                  )}
                </dd>
              </div>
              <div>
                <dt>Why it matters</dt>
                <dd>{issue.whyItMatters}</dd>
              </div>
              <div>
                <dt>Action taken</dt>
                <dd>{issue.actionTaken}</dd>
              </div>
            </dl>
          </article>
        ))}
      </div>

      <div className="heuristic-note">
        <strong>About the {data.outlierThresholdFactor}-fold screening heuristic:</strong>{' '}
        {data.outlierHeuristicRationale}
      </div>
    </section>
  );
}
