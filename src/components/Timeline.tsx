import { formatLakhs } from '../pipeline/rules';
import type { MetricChange, ProcessedFilings } from '../pipeline/types';

function Change({ change }: { readonly change: MetricChange }) {
  return (
    <span className="fy-metric-change">
      {change.kind === 'unavailable' ? `Not calculated: ${change.reason}` : change.formatted}
      {change.warning && <span className="cell-note">{change.warning}</span>}
    </span>
  );
}

interface TimelineProps {
  readonly data: ProcessedFilings;
}

export function Timeline({ data }: TimelineProps) {
  const loanConflict = data.loanRecords.find((l) => l.hasDateOrderConflict);

  return (
    <section id="timeline" className="card" aria-labelledby="timeline-heading">
      <div className="section-header">
        <div>
          <p className="section-eyebrow">Section 3</p>
          <h2 id="timeline-heading" className="section-title">
            Company timeline by financial year
          </h2>
          <p className="section-subtitle">
            Revenue, profit, year-on-year changes, and corporate events grouped by financial year,
            including missing and doubtful years. Events are shown alongside figures without
            claiming causes.
          </p>
        </div>
      </div>

      <div className="fy-timeline">
        {data.yearlySeries.map((year) => {
          const events = data.timelineEvents.filter((e) => e.financialYear === year.financialYear);
          return (
            <article
              key={year.financialYear}
              className={`fy-group ${
                year.status === 'missing'
                  ? 'fy-missing'
                  : year.status === 'uncertain'
                    ? 'fy-uncertain'
                    : ''
              }`}
            >
              <div className="fy-group-head">
                <div className="fy-group-title-row">
                  <h3 className="fy-group-title mono">FY{year.financialYear}</h3>
                  {year.status === 'normal' && <span className="badge badge-retained">Normal</span>}
                  {year.status === 'part_year' && (
                    <span className="badge badge-corrected">Part year</span>
                  )}
                  {year.status === 'missing' && <span className="badge badge-excluded">Missing</span>}
                  {year.status === 'uncertain' && (
                    <span className="badge badge-uncertain">Doubtful</span>
                  )}
                  {year.sourceId && (
                    <span className="badge badge-excluded mono">{year.sourceId}</span>
                  )}
                </div>

                <div className="fy-metrics">
                  <div className="fy-metric">
                    <span className="fy-metric-label">Revenue</span>
                    <span className="fy-metric-value">
                      {year.revenueLakhs !== null ? `₹${formatLakhs(year.revenueLakhs)} lakh` : 'Missing'}
                    </span>
                    <Change change={year.revenueYoY} />
                  </div>
                  <div className="fy-metric">
                    <span className="fy-metric-label">
                      {year.profitLakhs !== null && year.profitLakhs < 0 ? 'Loss' : 'Profit'}
                    </span>
                    <span
                      className={`fy-metric-value ${
                        year.profitLakhs !== null && year.profitLakhs < 0 ? 'text-loss' : ''
                      }`}
                    >
                      {year.profitLakhs !== null ? `₹${formatLakhs(Math.abs(year.profitLakhs))} lakh` : 'Missing'}
                    </span>
                    <Change change={year.profitYoY} />
                  </div>
                </div>
              </div>

              {events.length > 0 ? (
                <ul className="fy-events">
                  {events.map((event) => (
                    <li key={event.id} className="fy-event-item">
                      <span className="timeline-date">{event.date}</span>
                      <span className="timeline-title">{event.title}</span>
                      <span className="badge badge-excluded mono">{event.sourceId}</span>
                      {event.badge && (
                        <span
                          className={`badge ${event.uncertain ? 'badge-uncertain' : 'badge-corrected'}`}
                        >
                          {event.badge}
                        </span>
                      )}
                      <span className="fy-event-detail">{event.detail}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="fy-no-events">No non-Accounts events recorded in this period.</p>
              )}
            </article>
          );
        })}
      </div>

      {loanConflict && (
        <div className="loan-callout" role="note">
          <strong>Loan date-order note ({loanConflict.repaidId} / {loanConflict.registeredId}):</strong>{' '}
          {loanConflict.statusText} Both filings are retained and shown on their recorded dates.
        </div>
      )}
    </section>
  );
}
