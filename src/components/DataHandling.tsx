import { useState } from 'react';
import { formatInr, formatLakhs } from '../pipeline/rules';
import type { HandlingAction, NormalisedFiling, ProcessedFilings } from '../pipeline/types';

interface DataHandlingProps {
  readonly data: ProcessedFilings;
}

type FilterKey = 'all' | HandlingAction;

function renderOriginalValue(row: NormalisedFiling): string {
  const raw = row.raw;
  switch (raw.form) {
    case 'Accounts': {
      const revText = typeof raw.revenue === 'number' ? formatInr(raw.revenue) : 'missing';
      const profText = typeof raw.profit === 'number' ? formatInr(raw.profit) : 'missing';
      return `Rev ${revText}, Prof ${profText} (${raw.unit})`;
    }
    case 'Incorporation':
      return `Capital ₹${formatInr(raw.capital_inr)}`;
    case 'Share allotment':
      return `${raw.shares.toLocaleString('en-IN')} shares, ₹${formatInr(raw.raised_inr)}`;
    case 'Loan registered':
    case 'Loan repaid':
      return `${raw.lender}: ₹${formatInr(raw.amount_inr)}`;
    case 'Annual return':
      return `${raw.shareholders} shareholders`;
    case 'Director left':
    case 'Director joined':
      return raw.name;
  }
}

function renderProcessedValue(row: NormalisedFiling): string {
  if (row.raw.form === 'Accounts') {
    const revText = row.revenueLakhs !== null ? `₹${formatLakhs(row.revenueLakhs)}L` : 'missing';
    const profit = row.profitLakhs;
    const profText =
      profit === null ? 'Prof missing' : `${profit < 0 ? 'Loss' : 'Prof'} ₹${formatLakhs(Math.abs(profit))}L`;
    return `Rev ${revText}, ${profText}`;
  }
  if (row.amountLakhs !== null) {
    return `₹${formatLakhs(row.amountLakhs)} lakh`;
  }
  return 'Unchanged';
}

export function DataHandling({ data }: DataHandlingProps) {
  const [filter, setFilter] = useState<FilterKey>('all');

  const counts = {
    all: data.normalRecords.length,
    corrected: data.normalRecords.filter((r) => r.action === 'corrected').length,
    excluded: data.normalRecords.filter((r) => r.action === 'excluded').length,
    uncertain: data.normalRecords.filter((r) => r.action === 'uncertain').length,
    retained: data.normalRecords.filter((r) => r.action === 'retained').length,
  };

  const rows =
    filter === 'all'
      ? data.normalRecords
      : data.normalRecords.filter((r) => r.action === filter);

  const filterButtons: { key: FilterKey; label: string }[] = [
    { key: 'all', label: `All rows (${counts.all})` },
    { key: 'corrected', label: `Corrected (${counts.corrected})` },
    { key: 'excluded', label: `Excluded (${counts.excluded})` },
    { key: 'uncertain', label: `Uncertain (${counts.uncertain})` },
    { key: 'retained', label: `Retained (${counts.retained})` },
  ];

  return (
    <section id="handling" className="card" aria-labelledby="handling-heading">
      <div className="section-header">
        <div>
          <p className="section-eyebrow">Section 6</p>
          <h2 id="handling-heading" className="section-title">
            How the data was handled
          </h2>
          <p className="section-subtitle">
            Complete audit lineage of all {data.rawCount} raw rows from the immutable source file,
            including duplicate and superseded records.
          </p>
        </div>
      </div>

      <div className="filter-bar" role="group" aria-label="Filter audit rows by action">
        {filterButtons.map((btn) => (
          <button
            key={btn.key}
            type="button"
            className={`filter-btn ${filter === btn.key ? 'active' : ''}`}
            onClick={() => setFilter(btn.key)}
            aria-pressed={filter === btn.key}
          >
            {btn.label}
          </button>
        ))}
      </div>

      <div className="table-wrap" role="region" aria-label="Data handling audit table" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Form</th>
              <th>FY</th>
              <th>Date (Original → Normalised)</th>
              <th>Original Value &amp; Unit</th>
              <th>Processed Value</th>
              <th>Action</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={`${row.sourceId}-${row.rowIndex}`}
                className={
                  row.action === 'excluded'
                    ? 'row-excluded'
                    : row.action === 'uncertain'
                      ? 'row-uncertain'
                      : undefined
                }
              >
                <td className="mono">{row.sourceId}</td>
                <td>
                  {row.form}
                  {row.note && <span className="cell-note">Note: {row.note}</span>}
                </td>
                <td className="mono">
                  {row.financialYear ? `FY${row.financialYear}` : '—'}
                </td>
                <td className="mono">
                  {row.dateWasNormalised
                    ? `${row.originalDate} → ${row.normalisedDate}`
                    : row.normalisedDate}
                </td>
                <td>{renderOriginalValue(row)}</td>
                <td>{renderProcessedValue(row)}</td>
                <td>
                  <span className={`badge badge-${row.action}`}>{row.action}</span>
                </td>
                <td>{row.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
