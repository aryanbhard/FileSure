export type MonetaryUnit = 'rupees' | 'lakhs' | 'crores';

export type FilingForm =
  | 'Incorporation'
  | 'Accounts'
  | 'Annual return'
  | 'Share allotment'
  | 'Loan registered'
  | 'Loan repaid'
  | 'Director left'
  | 'Director joined';

export type HandlingAction = 'corrected' | 'excluded' | 'retained' | 'uncertain';

export type IssueSeverity = 'high' | 'medium' | 'low' | 'info';

export type IssueRule =
  | 'date_format'
  | 'duplicate'
  | 'unit_conversion'
  | 'revision'
  | 'missing_accounts'
  | 'missing_annual_return'
  | 'part_year'
  | 'filing_timing'
  | 'magnitude_outlier'
  | 'loan_date_order'
  | 'unusual_change';

export interface BaseRawFiling {
  readonly id: string;
  readonly form: FilingForm;
  readonly filed: string;
  readonly financial_year: string | null;
  readonly note?: string;
}

export interface IncorporationFiling extends BaseRawFiling {
  readonly form: 'Incorporation';
  readonly directors: readonly string[];
  readonly capital_inr: number;
}

export interface AccountsFiling extends BaseRawFiling {
  readonly form: 'Accounts';
  readonly financial_year: string;
  readonly unit: MonetaryUnit;
  readonly revenue?: number | null;
  readonly profit?: number | null;
}

export interface AnnualReturnFiling extends BaseRawFiling {
  readonly form: 'Annual return';
  readonly financial_year: string;
  readonly shareholders: number;
}

export interface ShareAllotmentFiling extends BaseRawFiling {
  readonly form: 'Share allotment';
  readonly shares: number;
  readonly raised_inr: number;
}

export interface LoanRegisteredFiling extends BaseRawFiling {
  readonly form: 'Loan registered';
  readonly lender: string;
  readonly amount_inr: number;
}

export interface LoanRepaidFiling extends BaseRawFiling {
  readonly form: 'Loan repaid';
  readonly lender: string;
  readonly amount_inr: number;
}

export interface DirectorLeftFiling extends BaseRawFiling {
  readonly form: 'Director left';
  readonly name: string;
}

export interface DirectorJoinedFiling extends BaseRawFiling {
  readonly form: 'Director joined';
  readonly name: string;
}

export type RawFiling =
  | IncorporationFiling
  | AccountsFiling
  | AnnualReturnFiling
  | ShareAllotmentFiling
  | LoanRegisteredFiling
  | LoanRepaidFiling
  | DirectorLeftFiling
  | DirectorJoinedFiling;

export interface RawFilingsDocument {
  readonly note: string;
  readonly company: string;
  readonly filings: readonly RawFiling[];
}

export interface ValueTrace {
  readonly sourceId: string;
  readonly originalValue: string;
  readonly originalUnit: string;
  readonly normalisedValue: string;
  readonly action: HandlingAction;
  readonly reason: string;
}

export interface NormalisedFiling {
  readonly rowIndex: number;
  readonly sourceId: string;
  readonly form: FilingForm;
  readonly originalDate: string;
  readonly normalisedDate: string;
  readonly dateWasNormalised: boolean;
  readonly financialYear: string | null;
  readonly action: HandlingAction;
  readonly reason: string;
  readonly isDuplicate: boolean;
  readonly isSuperseded: boolean;
  readonly isPartYear: boolean;
  readonly isUncertain: boolean;
  readonly isIncludedInSeries: boolean;
  readonly originalUnit: MonetaryUnit | 'inr' | 'none';
  readonly originalRevenue: number | null;
  readonly originalProfit: number | null;
  readonly revenueLakhs: number | null;
  readonly profitLakhs: number | null;
  readonly amountInr: number | null;
  readonly amountLakhs: number | null;
  readonly note: string | null;
  readonly raw: RawFiling;
  readonly traces: readonly ValueTrace[];
}

export interface DataIssue {
  readonly id: string;
  readonly rule: IssueRule;
  readonly severity: IssueSeverity;
  readonly title: string;
  readonly whatHappened: string;
  readonly affectedYears: readonly string[];
  readonly affectedRecords: readonly string[];
  readonly whyItMatters: string;
  readonly actionTaken: string;
  readonly disposition: HandlingAction;
}

export type YearStatus = 'normal' | 'part_year' | 'missing' | 'uncertain';

export interface MetricChange {
  readonly kind: 'percentage' | 'sign_transition' | 'unavailable';
  readonly percent: number | null;
  readonly formatted: string;
  readonly warning: string | null;
  readonly reason: string | null;
}

export interface YearlyFinancialRecord {
  readonly financialYear: string;
  readonly status: YearStatus;
  readonly sourceId: string | null;
  readonly filedDate: string | null;
  readonly originalUnit: MonetaryUnit | null;
  readonly originalRevenue: number | null;
  readonly originalProfit: number | null;
  readonly revenueLakhs: number | null;
  readonly profitLakhs: number | null;
  readonly plotInChart: boolean;
  readonly isLateTimingNote: boolean;
  readonly hasRevisedSelection: boolean;
  readonly supersededSourceIds: readonly string[];
  readonly annualReturnPresent: boolean;
  readonly revenueYoY: MetricChange;
  readonly profitYoY: MetricChange;
  readonly notes: readonly string[];
}

export interface TimelineEvent {
  readonly id: string;
  readonly sourceId: string;
  readonly date: string;
  readonly originalDate: string;
  readonly financialYear: string | null;
  readonly category: 'incorporation' | 'capital' | 'loan' | 'director' | 'return';
  readonly title: string;
  readonly detail: string;
  readonly uncertain: boolean;
  readonly badge: string | null;
}

export interface LoanConsistencyRecord {
  readonly lender: string;
  readonly amountInr: number;
  readonly amountLakhs: number;
  readonly registeredId: string | null;
  readonly registeredDate: string | null;
  readonly repaidId: string | null;
  readonly repaidDate: string | null;
  readonly hasDateOrderConflict: boolean;
  readonly statusText: string;
}

export interface ProcessedFilings {
  readonly company: string;
  readonly demonstrationNote: string;
  readonly financialYearSpan: string;
  readonly incorporationDate: string | null;
  readonly rawCount: number;
  readonly uniqueFilingCount: number;
  readonly duplicateCount: number;
  readonly normalRecords: readonly NormalisedFiling[];
  readonly yearlySeries: readonly YearlyFinancialRecord[];
  readonly timelineEvents: readonly TimelineEvent[];
  readonly issues: readonly DataIssue[];
  readonly loanRecords: readonly LoanConsistencyRecord[];
  readonly missingAccountYears: readonly string[];
  readonly absentAnnualReturnYears: readonly string[];
  readonly uncertainYears: readonly string[];
  readonly modalFilingMonth: number | null;
  readonly outlierThresholdFactor: number;
  readonly outlierHeuristicRationale: string;
}

export interface BusinessNarrative {
  readonly oneMinuteSummary: string;
  readonly summaryWordCount: number;
  readonly interpretationPoints: readonly {
    readonly heading: string;
    readonly body: string;
  }[];
  readonly limitationNote: string;
}
