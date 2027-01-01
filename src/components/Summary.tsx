import type { BusinessNarrative } from '../pipeline/types';

interface SummaryProps {
  readonly narrative: BusinessNarrative;
}

export function Summary({ narrative }: SummaryProps) {
  return (
    <section id="summary" className="card" aria-labelledby="summary-heading">
      <div className="section-header">
        <div>
          <p className="section-eyebrow">Section 2</p>
          <h2 id="summary-heading" className="section-title">
            One-minute summary
          </h2>
        </div>
        <span className="badge badge-retained">{narrative.summaryWordCount} / 120 words</span>
      </div>

      <div className="summary-box">
        <p className="summary-text">{narrative.oneMinuteSummary}</p>
        <p className="summary-meta">
          Generated deterministically from processed filing records using fixed templates. No AI
          calls or invented explanations.
        </p>
      </div>
    </section>
  );
}
