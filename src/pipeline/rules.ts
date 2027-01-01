import type { MonetaryUnit, RawFiling } from './types';

/**
 * Screening heuristic for magnitude anomalies:
 * flags any Accounts revenue that is smaller than 1/20th (or greater than 20x)
 * of the median of its immediate valid neighbouring years.
 *
 * Rationale: catches likely order-of-magnitude unit label errors (e.g., crores
 * mislabelled as lakhs produces a ~100x drop). A 20x cutoff leaves comfortable room
 * for genuine high growth (such as part-year transitions or expansion) while still
 * catching severe scale mismatches.
 *
 * Limitation: this is a screening heuristic, NOT proof of data error. A genuine
 * business disruption, restructuring, or partial suspension could also produce
 * a 20x swing. Flagged records are always retained as original values and marked
 * uncertain — never automatically multiplied or rewritten.
 */
export const OUTLIER_THRESHOLD_FACTOR = 20;

export const OUTLIER_HEURISTIC_RATIONALE =
  'Accounts revenue is screened against adjacent valid years using a 20-fold ratio threshold. ' +
  'This is a screening heuristic designed to catch possible unit-label mismatches (for example, crores ' +
  'entered as lakhs), not proof that a filing is incorrect. Genuine shocks or suspensions could trigger ' +
  'it too, so flagged figures are retained verbatim and marked uncertain rather than auto-corrected.';

/**
 * Flags unusual but plausible single-year revenue changes above 100% (excluding
 * part-year transitions which have their own comparison rule).
 */
export const UNUSUAL_GROWTH_THRESHOLD_PERCENT = 100;

const DMY_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

export function normaliseDate(dateStr: string): { normalised: string; changed: boolean } {
  const match = DMY_RE.exec(dateStr);
  if (!match) {
    return { normalised: dateStr, changed: false };
  }
  const day = match[1];
  const month = match[2];
  const year = match[3];
  return { normalised: `${year}-${month}-${day}`, changed: true };
}

export function convertToLakhs(value: number, unit: MonetaryUnit): number {
  switch (unit) {
    case 'rupees':
      return roundPrecise(value / 100_000);
    case 'crores':
      return roundPrecise(value * 100);
    case 'lakhs':
      return roundPrecise(value);
  }
}

export function inrToLakhs(inr: number): number {
  return roundPrecise(inr / 100_000);
}

export function roundPrecise(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatLakhs(value: number): string {
  return value.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatInr(value: number): string {
  return value.toLocaleString('en-IN', {
    maximumFractionDigits: 0,
  });
}

export function formatMonthName(monthIndex1Based: number): string {
  const names = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return names[monthIndex1Based - 1] ?? `Month ${monthIndex1Based}`;
}

export function parseFinancialYearStart(fy: string): number {
  return Number(fy.slice(0, 4));
}

export function formatFinancialYearFromStart(startYear: number): string {
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}

export function getFinancialYearForDate(isoDate: string): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const startYear = month >= 4 ? year : year - 1;
  return formatFinancialYearFromStart(startYear);
}

export function isDateAfterFyStart(isoDate: string, financialYear: string): boolean {
  const startYear = parseFinancialYearStart(financialYear);
  const fyStart = `${startYear}-04-01`;
  return isoDate > fyStart;
}

export function buildDuplicateSignature(filing: RawFiling, normalisedDate: string): string {
  const base = `${filing.id}|${filing.form}|${normalisedDate}|${filing.financial_year ?? ''}|${filing.note ?? ''}`;
  switch (filing.form) {
    case 'Incorporation':
      return `${base}|${filing.directors.join(',')}|${filing.capital_inr}`;
    case 'Accounts':
      return `${base}|${filing.unit}|${filing.revenue ?? 'missing'}|${filing.profit ?? 'missing'}`;
    case 'Annual return':
      return `${base}|${filing.shareholders}`;
    case 'Share allotment':
      return `${base}|${filing.shares}|${filing.raised_inr}`;
    case 'Loan registered':
    case 'Loan repaid':
      return `${base}|${filing.lender}|${filing.amount_inr}`;
    case 'Director left':
    case 'Director joined':
      return `${base}|${filing.name}`;
  }
}

export function isRevisedAccountsNote(note: string | undefined): boolean {
  if (!note) {
    return false;
  }
  return /revised/i.test(note);
}

export function computeMedian(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) {
    return 0;
  }
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  const low = sorted[mid - 1] ?? 0;
  const high = sorted[mid] ?? 0;
  return (low + high) / 2;
}

export function isMagnitudeOutlier(
  candidateRevenueLakhs: number,
  neighbourRevenuesLakhs: readonly number[],
  thresholdFactor: number = OUTLIER_THRESHOLD_FACTOR,
): { readonly isOutlier: boolean; readonly ratioToMedian: number | null; readonly median: number | null } {
  const positiveNeighbours = neighbourRevenuesLakhs.filter((v) => v > 0);
  if (positiveNeighbours.length === 0 || candidateRevenueLakhs <= 0) {
    return { isOutlier: false, ratioToMedian: null, median: null };
  }
  const median = computeMedian(positiveNeighbours);
  const ratio = candidateRevenueLakhs / median;
  const isOutlier = ratio <= 1 / thresholdFactor || ratio >= thresholdFactor;
  return { isOutlier, ratioToMedian: ratio, median };
}

export function findModalFilingMonth(months: readonly number[]): number | null {
  if (months.length === 0) {
    return null;
  }
  const counts = new Map<number, number>();
  for (const m of months) {
    counts.set(m, (counts.get(m) ?? 0) + 1);
  }
  let bestMonth: number | null = null;
  let bestCount = 0;
  for (const [month, count] of counts.entries()) {
    if (count > bestCount || (count === bestCount && bestMonth !== null && month < bestMonth)) {
      bestMonth = month;
      bestCount = count;
    }
  }
  return bestCount > 1 ? bestMonth : null;
}

/** A negative profit is worded as a loss. */
export function formatProfit(lakhs: number): string {
  return lakhs < 0 ? `Loss ₹${formatLakhs(Math.abs(lakhs))} lakh` : `₹${formatLakhs(lakhs)} lakh`;
}
