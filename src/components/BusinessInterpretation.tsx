import type { BusinessNarrative } from '../pipeline/types';

interface BusinessInterpretationProps {
  readonly narrative: BusinessNarrative;
}

export function BusinessInterpretation({ narrative }: BusinessInterpretationProps) {
  return (
    <section id="interpretation" className="card" aria-labelledby="interp-heading">
      <div className="section-header">
        <div>
          <p className="section-eyebrow">Section 7</p>
          <h2 id="interp-heading" className="section-title">
            Business interpretation
          </h2>
          <p className="section-subtitle">
            Plain-language observations grounded in the processed filings, without unsupported
            causal claims.
          </p>
        </div>
      </div>

      <div className="interp-grid">
        {narrative.interpretationPoints.map((point) => (
          <article key={point.heading} className="interp-card">
            <h3>{point.heading}</h3>
            <p>{point.body}</p>
          </article>
        ))}
      </div>

      <p className="limitation-note">{narrative.limitationNote}</p>
    </section>
  );
}
