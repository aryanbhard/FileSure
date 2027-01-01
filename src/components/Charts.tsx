import { useEffect, useRef, useState } from 'react';
import { formatLakhs, formatProfit } from '../pipeline/rules';
import type { ProcessedFilings, YearlyFinancialRecord } from '../pipeline/types';

interface ChartsProps {
  readonly data: ProcessedFilings;
}

interface BarChartProps {
  readonly title: string;
  readonly subtitle: string;
  readonly series: readonly YearlyFinancialRecord[];
  readonly metric: 'revenue' | 'profit';
  readonly ariaLabel: string;
}

function formatShortFy(fy: string): string {
  return `FY${fy.slice(2)}`;
}

/** Below this width nine columns cannot hold readable labels, so years become rows. */
const ROW_LAYOUT_BELOW = 460;

/** Width of the chart's container, so one SVG unit is always one CSS pixel. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

function barFill(item: YearlyFinancialRecord, metric: 'revenue' | 'profit', value: number): string {
  if (metric === 'profit') return value < 0 ? '#b42318' : '#0f766e';
  return item.status === 'part_year' ? '#648cb3' : '#1e4d7b';
}

function valueLabel(metric: 'revenue' | 'profit', value: number): string {
  return metric === 'profit' && value < 0 ? `Loss ${formatLakhs(Math.abs(value))}` : formatLakhs(value);
}

interface RowChartProps {
  readonly series: readonly YearlyFinancialRecord[];
  readonly metric: 'revenue' | 'profit';
  readonly ariaLabel: string;
  readonly width: number;
}

function RowChart({ series, metric, ariaLabel, width }: RowChartProps) {
  const rowH = 32;
  const labelW = 56;
  const valueW = 62;
  const values = series.map((y) =>
    y.plotInChart ? (metric === 'revenue' ? y.revenueLakhs : y.profitLakhs) : null,
  );
  const known = values.filter((v): v is number => v !== null);
  const max = Math.max(0, ...known);
  const min = Math.min(0, ...known);
  const left = labelW + (min < 0 ? valueW : 0);
  const scale = (width - left - valueW) / (max - min || 1);
  const zeroX = left - min * scale;
  const height = series.length * rowH;

  return (
    <svg className="chart-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
      <line x1={zeroX} x2={zeroX} y1={0} y2={height} stroke="#6b7280" />
      {series.map((item, i) => {
        const value = values[i] ?? null;
        const mid = i * rowH + rowH / 2;
        const barW = value === null ? 0 : Math.max(2, Math.abs(value) * scale);
        const negative = value !== null && value < 0;
        const note = item.status === 'uncertain' ? 'Doubtful: not plotted' : 'Missing';
        return (
          <g key={item.financialYear}>
            <text x={0} y={item.status === 'part_year' ? mid - 2 : mid + 4} fontSize="11" fill="#374151">
              {formatShortFy(item.financialYear)}
            </text>
            {item.status === 'part_year' && (
              <text x={0} y={mid + 11} fontSize="10" fill="#6b7280">(part yr)</text>
            )}
            {value === null ? (
              <>
                <rect x={labelW} y={mid - 10} width={width - labelW - 1} height={20} rx="3" fill={item.status === 'uncertain' ? '#fff7ed' : '#f3f4f6'} stroke={item.status === 'uncertain' ? '#c2410c' : '#9ca3af'} strokeDasharray="4 3" />
                <text x={labelW + (width - labelW) / 2} y={mid + 4} textAnchor="middle" fontSize="11" fill={item.status === 'uncertain' ? '#9a3412' : '#4b5563'}>{note}</text>
              </>
            ) : (
              <>
                <rect x={negative ? zeroX - barW : zeroX} y={mid - 8} width={barW} height={16} rx="2" fill={barFill(item, metric, value)} />
                <text x={negative ? zeroX - barW - 5 : zeroX + barW + 5} y={mid + 4} textAnchor={negative ? 'end' : 'start'} fontSize="11" fontWeight="600" fill={negative ? '#991b1b' : '#1f2937'}>
                  {valueLabel(metric, value)}
                </text>
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function FinancialBarChart({ title, subtitle, series, metric, ariaLabel }: BarChartProps) {
  const { ref, width } = useWidth();
  const height = 270;
  const margin = { top: 28, right: 16, bottom: 52, left: 56 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const plottedValues = series
    .filter((y) => y.plotInChart)
    .map((y) => (metric === 'revenue' ? y.revenueLakhs : y.profitLakhs))
    .filter((v): v is number => v !== null);

  const rawMax = Math.max(0, ...plottedValues);
  const rawMin = Math.min(0, ...plottedValues);
  const maxVal = rawMax === 0 ? 10 : Math.ceil((rawMax * 1.15) / 10) * 10;
  const minVal = rawMin === 0 ? 0 : Math.floor((rawMin * 1.2) / 10) * 10;
  const range = maxVal - minVal || 1;

  const yPos = (val: number): number => margin.top + ((maxVal - val) / range) * plotH;
  const zeroY = yPos(0);

  const slotW = plotW / Math.max(series.length, 1);
  const barW = Math.min(34, slotW * 0.62);

  const tickCount = 4;
  const ticks: number[] = [];
  for (let i = 0; i <= tickCount; i++) {
    ticks.push(minVal + ((maxVal - minVal) * i) / tickCount);
  }
  const cleanTicks = ticks.filter((t) => Math.abs(t) >= range * 0.12);
  if (!cleanTicks.some((t) => Math.abs(t) < 0.01)) {
    cleanTicks.push(0);
  }
  cleanTicks.sort((a, b) => a - b);

  const patternId = `gap-hatch-${metric}`;

  return (
    <div className="chart-panel">
      <h3 className="chart-panel-title">{title}</h3>
      <p className="chart-panel-sub">{subtitle}</p>
      <div className="chart-svg-wrap" ref={ref}>
        {width < ROW_LAYOUT_BELOW ? (
          <RowChart series={series} metric={metric} ariaLabel={ariaLabel} width={width} />
        ) : (
        <svg
          className="chart-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={ariaLabel}
        >
          <defs>
            <pattern
              id={patternId}
              width="6"
              height="6"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line x1="0" y1="0" x2="0" y2="6" stroke="#d1d5db" strokeWidth="2" />
            </pattern>
          </defs>

          {/* Horizontal gridlines */}
          {cleanTicks.map((tick, idx) => {
            const y = yPos(tick);
            const isZero = Math.abs(tick) < 0.01;
            return (
              <g key={idx}>
                <line
                  x1={margin.left}
                  x2={width - margin.right}
                  y1={y}
                  y2={y}
                  stroke={isZero ? '#6b7280' : '#e5e7eb'}
                  strokeWidth={isZero ? 1.25 : 1}
                />
                <text
                  x={margin.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10.5"
                  fill="#6b7280"
                >
                  {Math.round(tick).toLocaleString('en-IN')}
                </text>
              </g>
            );
          })}

          {/* Bars and explicit gap / uncertain placeholders */}
          {series.map((item, idx) => {
            const cx = margin.left + slotW * idx + slotW / 2;
            const x = cx - barW / 2;

            if (item.status === 'missing') {
              return (
                <g key={item.financialYear}>
                  <title>{`FY${item.financialYear}: Missing Accounts filing (no interpolation)`}</title>
                  <rect
                    x={x}
                    y={margin.top}
                    width={barW}
                    height={plotH}
                    fill={`url(#${patternId})`}
                    stroke="#9ca3af"
                    strokeDasharray="3 3"
                    rx="3"
                  />
                  <text
                    x={cx}
                    y={margin.top + plotH / 2}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="600"
                    fill="#4b5563"
                    transform={`rotate(-90 ${cx} ${margin.top + plotH / 2})`}
                  >
                    Missing
                  </text>
                  <text
                    x={cx}
                    y={height - 24}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#6b7280"
                  >
                    {formatShortFy(item.financialYear)}
                  </text>
                </g>
              );
            }

            if (item.status === 'uncertain') {
              return (
                <g key={item.financialYear}>
                  <title>
                    {`FY${item.financialYear}: Excluded uncertain filing (${item.sourceId}). Original value retained in table only.`}
                  </title>
                  <rect
                    x={x}
                    y={margin.top + plotH * 0.12}
                    width={barW}
                    height={plotH * 0.88}
                    fill="#fff7ed"
                    stroke="#c2410c"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                    rx="3"
                  />
                  <text
                    x={cx}
                    y={margin.top + plotH * 0.56}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#9a3412"
                    transform={`rotate(-90 ${cx} ${margin.top + plotH * 0.56})`}
                  >
                    Doubtful
                  </text>
                  <text
                    x={cx}
                    y={height - 24}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#9a3412"
                    fontWeight="600"
                  >
                    {formatShortFy(item.financialYear)}
                  </text>
                </g>
              );
            }

            const value = metric === 'revenue' ? item.revenueLakhs : item.profitLakhs;
            if (value === null) {
              return (
                <g key={item.financialYear}>
                  <title>{`FY${item.financialYear} (${item.sourceId}): Missing ${metric} (no interpolation)`}</title>
                  <rect
                    x={x}
                    y={margin.top}
                    width={barW}
                    height={plotH}
                    fill={`url(#${patternId})`}
                    stroke="#9ca3af"
                    strokeDasharray="3 3"
                    rx="3"
                  />
                  <text
                    x={cx}
                    y={margin.top + plotH / 2}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="600"
                    fill="#4b5563"
                    transform={`rotate(-90 ${cx} ${margin.top + plotH / 2})`}
                  >
                    Missing
                  </text>
                  <text
                    x={cx}
                    y={height - 24}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#6b7280"
                  >
                    {formatShortFy(item.financialYear)}
                  </text>
                </g>
              );
            }

            const isNegative = value < 0;
            const barTop = isNegative ? zeroY : yPos(value);
            const barHeight = Math.max(2, Math.abs(yPos(value) - zeroY));
            const fill = barFill(item, metric, value);

            const labelY = isNegative ? barTop + barHeight + 12 : barTop - 5;

            return (
              <g key={item.financialYear}>
                <title>
                  {`FY${item.financialYear} (${item.sourceId}): ${metric === 'profit' ? formatProfit(value) : `₹${formatLakhs(value)} lakh`}${
                    item.status === 'part_year' ? ' (part year)' : ''
                  }`}
                </title>
                <rect
                  x={x}
                  y={barTop}
                  width={barW}
                  height={barHeight}
                  fill={fill}
                  rx="2.5"
                />
                <text
                  x={cx}
                  y={labelY}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="600"
                  fill={isNegative ? '#991b1b' : '#1f2937'}
                >
                  {valueLabel(metric, value)}
                </text>
                <text
                  x={cx}
                  y={height - 24}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#374151"
                >
                  {formatShortFy(item.financialYear)}
                </text>
                {item.status === 'part_year' && (
                  <text
                    x={cx}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#6b7280"
                  >
                    (part yr)
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        )}
      </div>
    </div>
  );
}

export function Charts({ data }: ChartsProps) {
  const partYears = data.yearlySeries
    .filter((y) => y.status === 'part_year')
    .map((y) => `FY${y.financialYear}`);
  const lossYears = data.yearlySeries
    .filter((y) => y.plotInChart && y.profitLakhs !== null && y.profitLakhs < 0)
    .map((y) => `FY${y.financialYear}`);
  const missingLabels = data.missingAccountYears.map((y) => `FY${y}`);
  const missingRevenueLabels = data.yearlySeries
    .filter((y) => y.status !== 'missing' && y.revenueLakhs === null)
    .map((y) => `FY${y.financialYear}`);
  const missingProfitLabels = data.yearlySeries
    .filter((y) => y.status !== 'missing' && y.profitLakhs === null)
    .map((y) => `FY${y.financialYear}`);
  const uncertainLabels = data.uncertainYears.map((y) => `FY${y}`);

  const revenueSubtitle =
    partYears.length > 0
      ? `₹ lakh — ${partYears.join(', ')} is a part year`
      : '₹ lakh — annual reported revenue';

  const gapParts: string[] = [];
  if (missingLabels.length > 0) {
    gapParts.push(`a missing gap for ${missingLabels.join(', ')}`);
  }
  if (missingRevenueLabels.length > 0) {
    gapParts.push(`missing revenue for ${missingRevenueLabels.join(', ')}`);
  }
  if (uncertainLabels.length > 0) {
    gapParts.push(`an excluded doubtful placeholder for ${uncertainLabels.join(', ')}`);
  }
  const gapSuffix = gapParts.length > 0 ? ` showing ${gapParts.join(' and ')}` : '';

  const revenueAriaLabel = `Bar chart of annual revenue in lakhs across ${data.financialYearSpan}${gapSuffix}`;

  const profitDetails: string[] = [];
  if (lossYears.length > 0) {
    profitDetails.push(`losses in ${lossYears.join(' and ')}`);
  }
  if (missingLabels.length > 0) {
    profitDetails.push(`missing gap in ${missingLabels.join(', ')}`);
  }
  if (missingProfitLabels.length > 0) {
    profitDetails.push(`missing profit in ${missingProfitLabels.join(', ')}`);
  }
  if (uncertainLabels.length > 0) {
    profitDetails.push(`excluded doubtful placeholder in ${uncertainLabels.join(', ')}`);
  }
  const profitAriaLabel = `Bar chart of annual profit and loss in lakhs across ${data.financialYearSpan}${
    profitDetails.length > 0 ? ` showing ${profitDetails.join(', ')}` : ''
  }`;

  return (
    <section id="charts" className="card" aria-labelledby="charts-heading">
      <div className="section-header">
        <div>
          <p className="section-eyebrow">Section 4</p>
          <h2 id="charts-heading" className="section-title">
            Revenue and profit (₹ lakh)
          </h2>
          <p className="section-subtitle">
            All plotted values are normalised to lakhs. Missing and doubtful years are visibly
            separated without interpolation or connecting lines.
          </p>
        </div>
      </div>

      <div className="charts-grid">
        <FinancialBarChart
          title="Revenue by financial year"
          subtitle={revenueSubtitle}
          series={data.yearlySeries}
          metric="revenue"
          ariaLabel={revenueAriaLabel}
        />
        <FinancialBarChart
          title="Profit / loss by financial year"
          subtitle="₹ lakh — negative bars show losses"
          series={data.yearlySeries}
          metric="profit"
          ariaLabel={profitAriaLabel}
        />
      </div>

      <div className="chart-legend" aria-label="Chart legend">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#1e4d7b' }} />
          Revenue (full year)
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#648cb3' }} />
          Revenue (part year)
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#0f766e' }} />
          Profit
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#b42318' }} />
          Loss
        </span>
        <span className="legend-item">
          <span className="legend-swatch gap" />
          Missing year (gap)
        </span>
        <span className="legend-item">
          <span className="legend-swatch uncertain" />
          Uncertain (excluded from chart)
        </span>
      </div>

      <div className="table-wrap" role="region" aria-label="Year-by-year financial table alternative" tabIndex={0}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Financial Year</th>
              <th>Source</th>
              <th>Status</th>
              <th className="num">Revenue (₹ lakh)</th>
              <th>Revenue YoY</th>
              <th className="num">Profit (₹ lakh)</th>
              <th>Profit YoY</th>
            </tr>
          </thead>
          <tbody>
            {data.yearlySeries.map((row) => (
              <tr
                key={row.financialYear}
                className={
                  row.status === 'missing'
                    ? 'row-missing'
                    : row.status === 'uncertain'
                      ? 'row-uncertain'
                      : undefined
                }
              >
                <td className="mono">FY{row.financialYear}</td>
                <td className="mono">
                  {row.sourceId ?? '—'}
                  {row.supersededSourceIds.length > 0 && (
                    <span className="cell-note">
                      Supersedes {row.supersededSourceIds.join(', ')}
                    </span>
                  )}
                </td>
                <td>
                  {row.status === 'normal' && <span className="badge badge-retained">Normal</span>}
                  {row.status === 'part_year' && (
                    <span className="badge badge-corrected">Part year</span>
                  )}
                  {row.status === 'missing' && <span className="badge badge-excluded">Missing</span>}
                  {row.status === 'uncertain' && (
                    <span className="badge badge-uncertain">Doubtful</span>
                  )}
                  {row.isLateTimingNote && (
                    <span className="cell-note">Filed later than usual pattern</span>
                  )}
                </td>
                <td className="num">
                  {row.revenueLakhs !== null ? formatLakhs(row.revenueLakhs) : 'Missing'}
                  {row.status === 'uncertain' && (
                    <span className="cell-note">Original kept; excluded from chart</span>
                  )}
                </td>
                <td>
                  {row.revenueYoY.formatted}
                  {row.revenueYoY.warning && (
                    <span className="cell-note">{row.revenueYoY.warning}</span>
                  )}
                  {row.revenueYoY.reason && (
                    <span className="cell-note">{row.revenueYoY.reason}</span>
                  )}
                </td>
                <td
                  className={`num ${
                    row.profitLakhs !== null && row.profitLakhs < 0 ? 'text-loss' : ''
                  }`}
                >
                  {row.profitLakhs !== null ? valueLabel('profit', row.profitLakhs) : 'Missing'}
                </td>
                <td>
                  {row.profitYoY.formatted}
                  {row.profitYoY.reason && (
                    <span className="cell-note">{row.profitYoY.reason}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
