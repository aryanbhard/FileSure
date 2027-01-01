# FileSure

A client-side financial-filings storytelling application built with Vite, React, and strict TypeScript. It transforms a company's yearly corporate filings into a clear, traceable one-minute financial story without a backend, database, authentication, or external AI calls.

> **Demonstration Data:** The bundled dataset (`src/data/filings.json`) represents **Tarangini Packaging Private Limited**, a fictional company. Every filing and figure is made up and preserved verbatim as an immutable source file.

## Features

- **Immutable source & runtime validation:** `src/data/filings.json` is validated at load (`src/pipeline/validate.ts`); malformed input renders a plain error state instead of partial or misleading figures.
- **Pure, rule-based pipeline:** `processFilings()` (`src/pipeline/process.ts`) normalises dates, detects duplicates, converts rupees/crores to lakhs, resolves revised filings, identifies missing financial years and absent annual returns, detects part-year incorporation, notes later filing months neutrally, flags loan date-order contradictions, and screens for magnitude anomalies using a documented 20-fold heuristic.
- **Safe YoY calculations:** Never calculates growth across missing or uncertain years, and replaces percentage growth with plain-language transitions whenever profit is zero or negative in either year.
- **Deterministic narrative:** Fixed-template one-minute summary (≤120 words) and non-causal business interpretation (`src/pipeline/narrative.ts`).
- **Clear visualisations & auditability:** Custom SVG bar charts with visible missing/doubtful gaps, accessible table alternatives, a filterable 19-row handling audit table preserving full provenance, and responsive layouts verified at `360px`, `768px`, `1280px`, and `1440px`.

## Project Structure

```
FileSure/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── index.css
    ├── data/
    │   └── filings.json            # Original immutable source dataset
    ├── pipeline/
    │   ├── types.ts
    │   ├── validate.ts
    │   ├── rules.ts
    │   ├── metrics.ts
    │   ├── process.ts
    │   └── narrative.ts
    ├── components/
    │   ├── ErrorState.tsx
    │   ├── Overview.tsx
    │   ├── Summary.tsx
    │   ├── Timeline.tsx
    │   ├── Charts.tsx
    │   ├── DataFindings.tsx
    │   ├── DataHandling.tsx
    │   └── BusinessInterpretation.tsx
    └── __tests__/
        ├── pipeline.test.ts
        ├── metrics.test.ts
        └── narrative.test.ts
```

## Getting Started

Requires Node.js 20+ (tested on Node `v24.14.1` and npm `11.11.0`).

```bash
# Install dependencies (clean reproducible install)
npm ci

# Start local development server
npm run dev

# Run strict TypeScript type-checking
npm run typecheck

# Run unit tests (Vitest)
npm test

# Build for production (runs type-check + Vite bundle)
npm run build

# Preview production build locally
npm run preview
```

## Data Handling Notes

- **Unit normalisation:** All Accounts figures are displayed in lakhs (`1 crore = 100 lakhs = 10,000,000 rupees`), with original values and units preserved in the audit table.
- **20-fold anomaly heuristic:** Accounts revenue is screened against surrounding valid non-part-year neighbours using a 20-fold ratio threshold to flag possible unit-label mismatches. It is a screening heuristic, **not proof** of error; flagged filings (such as `S1239` for FY2023-24) are retained verbatim, marked uncertain, excluded from charts and YoY growth, and never automatically multiplied or rewritten.
- **Annual returns & filing timing:** Missing annual returns are reported strictly as absent from the supplied dataset (not as proof of non-filing), and later filing months are noted neutrally without alleging regulatory breaches.
- **Loan date-order conflict:** For `S1102` / `S1190`, repayment precedes registration; the application states neither "repaid" nor "outstanding".
