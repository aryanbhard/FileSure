import { useMemo } from 'react';
import rawFilingsJson from './data/filings.json';
import { BusinessInterpretation } from './components/BusinessInterpretation';
import { Charts } from './components/Charts';
import { DataFindings } from './components/DataFindings';
import { DataHandling } from './components/DataHandling';
import { ErrorState } from './components/ErrorState';
import { Overview } from './components/Overview';
import { Summary } from './components/Summary';
import { Timeline } from './components/Timeline';
import { generateNarrative } from './pipeline/narrative';
import { processFilings } from './pipeline/process';
import { validateFilingsDocument } from './pipeline/validate';

const NAV_ITEMS = [
  { href: '#overview', label: 'Overview' },
  { href: '#summary', label: 'Summary' },
  { href: '#timeline', label: 'Timeline' },
  { href: '#charts', label: 'Revenue & Profit' },
  { href: '#findings', label: 'Findings' },
  { href: '#handling', label: 'Handling' },
  { href: '#interpretation', label: 'Interpretation' },
];

export function App() {
  const state = useMemo(() => {
    const validated = validateFilingsDocument(rawFilingsJson);
    if (!validated.ok) {
      return { ok: false as const, errors: validated.errors };
    }
    const processed = processFilings(validated.data);
    const narrative = generateNarrative(processed);
    return { ok: true as const, processed, narrative };
  }, []);

  if (!state.ok) {
    return <ErrorState errors={state.errors} />;
  }

  return (
    <>
      <header className="site-header">
        <div className="container site-header-inner">
          <a href="#overview" className="brand-mark">
            <span className="brand-dot" aria-hidden="true" />
            <span>FileSure</span>
          </a>
          <nav className="nav-links" aria-label="Page sections">
            {NAV_ITEMS.map((item) => (
              <a key={item.href} href={item.href} className="nav-link">
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </header>

      <main className="container page-main">
        <Overview data={state.processed} />
        <Summary narrative={state.narrative} />
        <Timeline data={state.processed} />
        <Charts data={state.processed} />
        <DataFindings data={state.processed} />
        <DataHandling data={state.processed} />
        <BusinessInterpretation narrative={state.narrative} />
      </main>

      <footer className="site-footer">
        <div className="container">
          FileSure demonstration report · {state.processed.demonstrationNote} · Source dataset
          preserved unmodified.
        </div>
      </footer>
    </>
  );
}

export default App;
