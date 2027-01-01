import { formatLakhs } from '../pipeline/rules';
import type { ProcessedFilings } from '../pipeline/types';

interface OverviewProps {
  readonly data: ProcessedFilings;
}

function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(d)} ${monthNames[Number(m) - 1] ?? m} ${y}`;
}

export function Overview({ data }: OverviewProps) {
  // "Latest" cards use the newest financial year with an Accounts filing (never skip missing metrics).
  const accountYears = data.yearlySeries.filter((y) => y.sourceId !== null);
  const firstYear = accountYears[0];
  const latestYear = accountYears[accountYears.length - 1];
  const highSeverityCount = data.issues.filter((i) => i.severity === 'high').length;

  const latestRevValue =
    latestYear?.revenueLakhs !== null && latestYear?.revenueLakhs !== undefined
      ? `₹${formatLakhs(latestYear.revenueLakhs)} lakh`
      : 'Missing';

  const latestProfitValue =
    latestYear?.profitLakhs !== null && latestYear?.profitLakhs !== undefined
      ? `₹${formatLakhs(Math.abs(latestYear.profitLakhs))} lakh`
      : 'Missing';

  const startRevValue =
    firstYear?.revenueLakhs !== null && firstYear?.revenueLakhs !== undefined
      ? `₹${formatLakhs(firstYear.revenueLakhs)} lakh`
      : 'Missing';

  const latestRevSub = (() => {
    if (!latestYear) return 'No Accounts filing';
    if (latestYear.revenueYoY.kind === 'percentage') {
      return `FY${latestYear.financialYear} (${latestYear.revenueYoY.formatted} YoY)`;
    }
    if (latestYear.revenueYoY.reason) {
      return `FY${latestYear.financialYear} (YoY omitted: ${latestYear.revenueYoY.reason})`;
    }
    return `FY${latestYear.financialYear}`;
  })();

  const startRevLabel =
    firstYear?.status === 'part_year' ? 'Starting Revenue (Part Year)' : 'Starting Revenue';

  const startRevSub = (() => {
    if (!firstYear) return 'No Accounts filing';
    if (firstYear.status === 'part_year' && data.incorporationDate) {
      return `FY${firstYear.financialYear} (incorporated ${formatShortDate(data.incorporationDate)})`;
    }
    return `FY${firstYear.financialYear} (${firstYear.sourceId ?? 'Missing'})`;
  })();

  return (
    <section id="overview" className="card" aria-labelledby="overview-heading">
      <div className="demo-banner">
        Demonstration Data — {data.demonstrationNote}
      </div>
      <h1 id="overview-heading" className="overview-title">
        {data.company}
      </h1>
      <p className="overview-meta">
        Financial-year coverage: <strong>{data.financialYearSpan}</strong> ·{' '}
        {data.uniqueFilingCount} unique filings ({data.rawCount} raw rows, {data.duplicateCount}{' '}
        duplicate retained for audit) · All monetary values displayed in lakhs (1 crore = 100 lakhs
        = 10,000,000 rupees).
      </p>

      <div className="kpi-grid">
        <div className="kpi-card">
          <p className="kpi-label">Latest Reported Revenue</p>
          <p className="kpi-value">{latestRevValue}</p>
          <p className="kpi-sub">{latestRevSub}</p>
        </div>

        <div className="kpi-card">
          <p className="kpi-label">{(latestYear?.profitLakhs ?? 0) < 0 ? 'Latest Reported Loss' : 'Latest Reported Profit'}</p>
          <p className="kpi-value">{latestProfitValue}</p>
          <p className="kpi-sub">
            FY{latestYear?.financialYear ?? '—'} ({latestYear?.sourceId ?? 'Missing'}
            {latestYear?.status === 'uncertain' ? ' · doubtful' : ''})
          </p>
        </div>

        <div className="kpi-card">
          <p className="kpi-label">{startRevLabel}</p>
          <p className="kpi-value">{startRevValue}</p>
          <p className="kpi-sub">{startRevSub}</p>
        </div>

        <div className="kpi-card">
          <p className="kpi-label">Data Quality Flags</p>
          <p className="kpi-value">{data.issues.length}</p>
          <p className="kpi-sub">
            {highSeverityCount} high-attention ({data.missingAccountYears.length} missing yr,{' '}
            {data.uncertainYears.length} doubtful yr)
          </p>
        </div>
      </div>
    </section>
  );
}
