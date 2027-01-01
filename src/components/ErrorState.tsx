interface ErrorStateProps {
  readonly errors: readonly string[];
}

export function ErrorState({ errors }: ErrorStateProps) {
  return (
    <main className="error-shell" role="alert">
      <div className="error-card">
        <h1>Unable to load filing data</h1>
        <p>
          The supplied <code>filings.json</code> file did not pass validation, so no financial
          figures or commentary were rendered.
        </p>
        <ul>
          {errors.map((err, idx) => (
            <li key={idx}>{err}</li>
          ))}
        </ul>
      </div>
    </main>
  );
}
