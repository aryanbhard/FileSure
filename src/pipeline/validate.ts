import type {
  FilingForm,
  MonetaryUnit,
  RawFiling,
  RawFilingsDocument,
} from './types';

export type ValidationResult =
  | { readonly ok: true; readonly data: RawFilingsDocument }
  | { readonly ok: false; readonly errors: readonly string[] };

const VALID_FORMS = new Set<FilingForm>([
  'Incorporation',
  'Accounts',
  'Annual return',
  'Share allotment',
  'Loan registered',
  'Loan repaid',
  'Director left',
  'Director joined',
]);

const VALID_UNITS = new Set<MonetaryUnit>(['rupees', 'lakhs', 'crores']);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DMY_DATE_RE = /^\d{2}\/\d{2}\/\d{4}$/;
const FY_RE = /^(\d{4})-(\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isValidFilingDateString(value: string): boolean {
  if (ISO_DATE_RE.test(value)) {
    const [yStr, mStr, dStr] = value.split('-');
    return isValidCalendarDate(Number(yStr), Number(mStr), Number(dStr));
  }
  if (DMY_DATE_RE.test(value)) {
    const [dStr, mStr, yStr] = value.split('/');
    return isValidCalendarDate(Number(yStr), Number(mStr), Number(dStr));
  }
  return false;
}

export function isValidFinancialYear(value: string): boolean {
  const match = FY_RE.exec(value);
  if (!match) {
    return false;
  }
  const startYear = Number(match[1]);
  const endShort = Number(match[2]);
  return (startYear + 1) % 100 === endShort;
}

function validateFiling(entry: unknown, index: number, errors: string[]): RawFiling | null {
  const prefix = `filings[${index}]`;
  if (!isRecord(entry)) {
    errors.push(`${prefix} must be an object.`);
    return null;
  }

  if (!isNonEmptyString(entry.id)) {
    errors.push(`${prefix}.id must be a non-empty string.`);
  }
  if (!isNonEmptyString(entry.form) || !VALID_FORMS.has(entry.form as FilingForm)) {
    errors.push(`${prefix}.form must be a recognised filing form.`);
    return null;
  }
  if (!isNonEmptyString(entry.filed) || !isValidFilingDateString(entry.filed)) {
    errors.push(`${prefix}.filed must be a valid YYYY-MM-DD or DD/MM/YYYY date.`);
  }

  if (entry.financial_year !== null && entry.financial_year !== undefined) {
    if (!isNonEmptyString(entry.financial_year) || !isValidFinancialYear(entry.financial_year)) {
      errors.push(`${prefix}.financial_year must be null or a valid YYYY-YY span.`);
    }
  } else if (entry.financial_year === undefined) {
    errors.push(`${prefix}.financial_year must be present (string or null).`);
  }

  if (entry.note !== undefined && typeof entry.note !== 'string') {
    errors.push(`${prefix}.note must be a string when provided.`);
  }

  const form = entry.form as FilingForm;
  switch (form) {
    case 'Incorporation':
      if (
        !Array.isArray(entry.directors) ||
        entry.directors.length === 0 ||
        !entry.directors.every(isNonEmptyString)
      ) {
        errors.push(`${prefix}.directors must be a non-empty array of strings.`);
      }
      if (!isFiniteNumber(entry.capital_inr) || entry.capital_inr < 0) {
        errors.push(`${prefix}.capital_inr must be a non-negative finite number.`);
      }
      break;
    case 'Accounts':
      if (!isNonEmptyString(entry.financial_year)) {
        errors.push(`${prefix}.financial_year is required for Accounts filings.`);
      }
      if (!isNonEmptyString(entry.unit) || !VALID_UNITS.has(entry.unit as MonetaryUnit)) {
        errors.push(`${prefix}.unit must be "rupees", "lakhs", or "crores".`);
      }
      if (
        entry.revenue !== undefined &&
        entry.revenue !== null &&
        !isFiniteNumber(entry.revenue)
      ) {
        errors.push(`${prefix}.revenue must be a finite number, null, or omitted.`);
      }
      if (
        entry.profit !== undefined &&
        entry.profit !== null &&
        !isFiniteNumber(entry.profit)
      ) {
        errors.push(`${prefix}.profit must be a finite number, null, or omitted.`);
      }
      break;
    case 'Annual return':
      if (!isNonEmptyString(entry.financial_year)) {
        errors.push(`${prefix}.financial_year is required for Annual return filings.`);
      }
      if (!isFiniteNumber(entry.shareholders) || entry.shareholders < 0) {
        errors.push(`${prefix}.shareholders must be a non-negative finite number.`);
      }
      break;
    case 'Share allotment':
      if (!isFiniteNumber(entry.shares) || entry.shares <= 0) {
        errors.push(`${prefix}.shares must be a positive finite number.`);
      }
      if (!isFiniteNumber(entry.raised_inr) || entry.raised_inr < 0) {
        errors.push(`${prefix}.raised_inr must be a non-negative finite number.`);
      }
      break;
    case 'Loan registered':
    case 'Loan repaid':
      if (!isNonEmptyString(entry.lender)) {
        errors.push(`${prefix}.lender must be a non-empty string.`);
      }
      if (!isFiniteNumber(entry.amount_inr) || entry.amount_inr <= 0) {
        errors.push(`${prefix}.amount_inr must be a positive finite number.`);
      }
      break;
    case 'Director left':
    case 'Director joined':
      if (!isNonEmptyString(entry.name)) {
        errors.push(`${prefix}.name must be a non-empty string.`);
      }
      break;
  }

  return entry as unknown as RawFiling;
}

export function validateFilingsDocument(input: unknown): ValidationResult {
  const errors: string[] = [];

  if (!isRecord(input)) {
    return {
      ok: false,
      errors: ['Input must be a JSON object with "note", "company", and "filings".'],
    };
  }

  if (!isNonEmptyString(input.note)) {
    errors.push('"note" must be a non-empty string.');
  }
  if (!isNonEmptyString(input.company)) {
    errors.push('"company" must be a non-empty string.');
  }
  if (!Array.isArray(input.filings)) {
    errors.push('"filings" must be an array.');
    return { ok: false, errors };
  }
  if (input.filings.length === 0) {
    errors.push('"filings" must contain at least one filing record.');
  }

  const filings: RawFiling[] = [];
  for (let i = 0; i < input.filings.length; i++) {
    const validated = validateFiling(input.filings[i], i, errors);
    if (validated) {
      filings.push(validated);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      note: (input.note as string).trim(),
      company: (input.company as string).trim(),
      filings,
    },
  };
}
