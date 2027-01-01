import { formatLakhs, roundOneDecimal } from './rules';
import type { MetricChange, YearStatus } from './types';

function unavailable(reason: string): MetricChange {
  return {
    kind: 'unavailable',
    percent: null,
    formatted: 'Not calculated',
    warning: null,
    reason,
  };
}

export function formatSignedPercent(value: number): string {
  const rounded = roundOneDecimal(value);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)}%`;
}

export function calculateRevenueYoY(
  currentStatus: YearStatus,
  currentValue: number | null,
  previousStatus: YearStatus | null,
  previousValue: number | null,
  previousYearLabel: string | null,
): MetricChange {
  if (currentStatus === 'missing') {
    return unavailable('Accounts filing is missing for this year.');
  }
  if (currentStatus === 'uncertain') {
    return unavailable('Excluded from growth calculations because this year is flagged as uncertain.');
  }
  if (currentValue === null) {
    return unavailable('Revenue figure is unavailable.');
  }
  if (previousStatus === null || previousYearLabel === null) {
    return unavailable('First reported financial year in the dataset.');
  }
  if (previousStatus === 'missing') {
    return unavailable(`Prior year (FY${previousYearLabel}) is missing from the dataset.`);
  }
  if (previousStatus === 'uncertain') {
    return unavailable(`Prior year (FY${previousYearLabel}) is flagged as uncertain.`);
  }
  if (previousValue === null) {
    return unavailable(`Prior year (FY${previousYearLabel}) revenue is missing.`);
  }
  if (previousValue <= 0) {
    return unavailable(`Prior year (FY${previousYearLabel}) revenue is zero or negative.`);
  }

  const pct = roundOneDecimal(((currentValue - previousValue) / previousValue) * 100);
  const warning =
    previousStatus === 'part_year'
      ? `Not like for like: FY${previousYearLabel} was a part year, so this is not normal annual growth.`
      : null;

  return {
    kind: 'percentage',
    percent: pct,
    formatted: formatSignedPercent(pct),
    warning,
    reason: null,
  };
}

export function calculateProfitYoY(
  currentStatus: YearStatus,
  currentValue: number | null,
  previousStatus: YearStatus | null,
  previousValue: number | null,
  previousYearLabel: string | null,
): MetricChange {
  if (currentStatus === 'missing') {
    return unavailable('Accounts filing is missing for this year.');
  }
  if (currentStatus === 'uncertain') {
    return unavailable('Excluded from growth calculations because this year is flagged as uncertain.');
  }
  if (currentValue === null) {
    return unavailable('Profit figure is unavailable.');
  }
  if (previousStatus === null || previousYearLabel === null) {
    return unavailable('First reported financial year in the dataset.');
  }
  if (previousStatus === 'missing') {
    return unavailable(`Prior year (FY${previousYearLabel}) is missing from the dataset.`);
  }
  if (previousStatus === 'uncertain') {
    return unavailable(`Prior year (FY${previousYearLabel}) is flagged as uncertain.`);
  }
  if (previousValue === null) {
    return unavailable(`Prior year (FY${previousYearLabel}) profit is unavailable.`);
  }

  if (previousValue <= 0 || currentValue <= 0) {
    const fromLabel =
      previousValue < 0
        ? `loss of ₹${formatLakhs(Math.abs(previousValue))} lakh`
        : previousValue === 0
          ? '₹0 lakh (break-even)'
          : `profit of ₹${formatLakhs(previousValue)} lakh`;
    const toLabel =
      currentValue < 0
        ? `loss of ₹${formatLakhs(Math.abs(currentValue))} lakh`
        : currentValue === 0
          ? '₹0 lakh (break-even)'
          : `profit of ₹${formatLakhs(currentValue)} lakh`;

    return {
      kind: 'sign_transition',
      percent: null,
      formatted: `Moved from ${fromLabel} to ${toLabel}`,
      warning:
        previousStatus === 'part_year'
          ? `Not like for like: FY${previousYearLabel} was a part year, so this is not normal annual growth.`
          : null,
      reason: 'Percentage growth is omitted when profit is zero or negative in either year.',
    };
  }

  const pct = roundOneDecimal(((currentValue - previousValue) / previousValue) * 100);
  const warning =
    previousStatus === 'part_year'
      ? `Not like for like: FY${previousYearLabel} was a part year, so this is not normal annual growth.`
      : null;

  return {
    kind: 'percentage',
    percent: pct,
    formatted: formatSignedPercent(pct),
    warning,
    reason: null,
  };
}
