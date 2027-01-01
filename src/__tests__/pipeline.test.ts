import { describe, expect, it } from 'vitest';
import rawJson from '../data/filings.json';
import { processFilings } from '../pipeline/process';
import { isMagnitudeOutlier, OUTLIER_THRESHOLD_FACTOR } from '../pipeline/rules';
import type { RawFilingsDocument } from '../pipeline/types';
import { validateFilingsDocument } from '../pipeline/validate';

function loadProcessed() {
  const validated = validateFilingsDocument(rawJson);
  if (!validated.ok) {
    throw new Error(`Expected valid filings.json: ${validated.errors.join('; ')}`);
  }
  return { raw: validated.data, processed: processFilings(validated.data) };
}

describe('validation', () => {
  it('accepts the supplied filings.json verbatim', () => {
    const result = validateFilingsDocument(rawJson);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.company).toBe('Tarangini Packaging Private Limited');
      expect(result.data.filings).toHaveLength(19);
    }
  });

  it('rejects malformed input cleanly', () => {
    expect(validateFilingsDocument(null).ok).toBe(false);
    expect(validateFilingsDocument({}).ok).toBe(false);
    expect(
      validateFilingsDocument({
        note: 'demo',
        company: 'Acme',
        filings: [
          {
            id: 'X1',
            form: 'Accounts',
            filed: '2024-99-99',
            financial_year: '2023-24',
            unit: 'millions',
            revenue: 'bad',
            profit: 10,
          },
        ],
      }).ok,
    ).toBe(false);
  });
});

describe('data pipeline findings and rules', () => {
  it('keeps processing pure and does not mutate the source document', () => {
    const snapshot = JSON.stringify(rawJson);
    const { processed } = loadProcessed();
    expect(JSON.stringify(rawJson)).toBe(snapshot);
    expect(processed.rawCount).toBe(19);
    expect(processed.uniqueFilingCount).toBe(18);
    expect(processed.duplicateCount).toBe(1);
  });

  it('converts S1014 from rupees to lakhs and marks it corrected', () => {
    const { processed } = loadProcessed();
    const s1014 = processed.normalRecords.find((r) => r.sourceId === 'S1014');
    expect(s1014).toBeDefined();
    expect(s1014?.originalUnit).toBe('rupees');
    expect(s1014?.revenueLakhs).toBe(18.4);
    expect(s1014?.profitLakhs).toBe(-3.1);
    expect(s1014?.action).toBe('corrected');
    expect(s1014?.isPartYear).toBe(true);
    expect(processed.issues.some((i) => i.rule === 'unit_conversion' && i.affectedRecords.includes('S1014'))).toBe(
      true,
    );
  });

  it('identifies FY2016-17 as a part year following incorporation', () => {
    const { processed } = loadProcessed();
    const fy16 = processed.yearlySeries.find((y) => y.financialYear === '2016-17');
    expect(fy16?.status).toBe('part_year');
    const issue = processed.issues.find((i) => i.rule === 'part_year');
    expect(issue).toBeDefined();
    expect(issue?.affectedYears).toContain('2016-17');
    expect(issue?.disposition).toBe('retained');
  });

  it('converts S1204 from crores to lakhs and marks it corrected', () => {
    const { processed } = loadProcessed();
    const s1204 = processed.normalRecords.find((r) => r.sourceId === 'S1204');
    expect(s1204?.originalUnit).toBe('crores');
    expect(s1204?.revenueLakhs).toBe(638);
    expect(s1204?.profitLakhs).toBe(54);
    expect(s1204?.action).toBe('corrected');
  });

  it('normalises S1081 date format, counts once, and preserves both raw rows', () => {
    const { processed } = loadProcessed();
    const s1081Rows = processed.normalRecords.filter((r) => r.sourceId === 'S1081');
    expect(s1081Rows).toHaveLength(2);
    expect(s1081Rows.map((r) => r.normalisedDate)).toEqual(['2019-10-29', '2019-10-29']);
    expect(s1081Rows.some((r) => r.originalDate === '29/10/2019')).toBe(true);
    expect(s1081Rows.filter((r) => r.isDuplicate)).toHaveLength(1);
    expect(processed.issues.some((i) => i.rule === 'date_format' && i.affectedRecords.includes('S1081'))).toBe(true);
    expect(processed.issues.some((i) => i.rule === 'duplicate' && i.affectedRecords.includes('S1081'))).toBe(true);
  });

  it('reports FY2020-21 as missing with no interpolation', () => {
    const { processed } = loadProcessed();
    const fy20 = processed.yearlySeries.find((y) => y.financialYear === '2020-21');
    expect(fy20?.status).toBe('missing');
    expect(fy20?.revenueLakhs).toBeNull();
    expect(fy20?.profitLakhs).toBeNull();
    expect(fy20?.plotInChart).toBe(false);
    expect(processed.missingAccountYears).toEqual(['2020-21']);
  });

  it('retains S1129 and notes later filing timing without alleging a breach', () => {
    const { processed } = loadProcessed();
    const timingIssue = processed.issues.find((i) => i.rule === 'filing_timing');
    expect(timingIssue).toBeDefined();
    expect(timingIssue?.affectedRecords).toContain('S1129');
    expect(timingIssue?.disposition).toBe('retained');
    expect(timingIssue?.actionTaken.toLowerCase()).toContain('without alleging');
    expect(timingIssue?.whatHappened.toLowerCase()).not.toContain('breach');
  });

  it('selects revised S1171 over S1166 for FY2021-22 while retaining both rows', () => {
    const { processed } = loadProcessed();
    const fy21 = processed.yearlySeries.find((y) => y.financialYear === '2021-22');
    expect(fy21?.sourceId).toBe('S1171');
    expect(fy21?.revenueLakhs).toBe(412.9);
    expect(fy21?.profitLakhs).toBe(29.8);
    expect(fy21?.supersededSourceIds).toEqual(['S1166']);

    const s1166 = processed.normalRecords.find((r) => r.sourceId === 'S1166');
    expect(s1166?.isSuperseded).toBe(true);
    expect(s1166?.action).toBe('excluded');
  });

  it('keeps S1239 original values, marks uncertain, excludes from charts/growth, and never multiplies by 100', () => {
    const { processed } = loadProcessed();
    const s1239 = processed.normalRecords.find((r) => r.sourceId === 'S1239');
    expect(s1239?.revenueLakhs).toBe(8.91);
    expect(s1239?.profitLakhs).toBe(0.77);
    expect(s1239?.action).toBe('uncertain');
    expect(s1239?.isUncertain).toBe(true);

    const fy23 = processed.yearlySeries.find((y) => y.financialYear === '2023-24');
    expect(fy23?.status).toBe('uncertain');
    expect(fy23?.revenueLakhs).toBe(8.91);
    expect(fy23?.plotInChart).toBe(false);
    expect(fy23?.revenueYoY.kind).toBe('unavailable');
    expect(processed.uncertainYears).toEqual(['2023-24']);
  });

  it('flags S1102/S1190 loan date contradiction neutrally as uncertain', () => {
    const { processed } = loadProcessed();
    expect(processed.loanRecords).toHaveLength(1);
    const loan = processed.loanRecords[0];
    expect(loan?.hasDateOrderConflict).toBe(true);
    expect(loan?.registeredId).toBe('S1102');
    expect(loan?.repaidId).toBe('S1190');
    expect(loan?.registeredDate).toBe('2020-01-20');
    expect(loan?.repaidDate).toBe('2019-06-30');
    expect(loan?.statusText.toLowerCase()).toContain('cannot conclude');

    const issue = processed.issues.find((i) => i.rule === 'loan_date_order');
    expect(issue?.disposition).toBe('uncertain');
  });

  it('reports absent annual returns as absent from the dataset, not as unfiled', () => {
    const { processed } = loadProcessed();
    expect(processed.absentAnnualReturnYears).toEqual([
      '2018-19',
      '2019-20',
      '2020-21',
      '2021-22',
      '2023-24',
      '2024-25',
    ]);
    const issue = processed.issues.find((i) => i.rule === 'missing_annual_return');
    expect(issue).toBeDefined();
    expect(issue?.actionTaken.toLowerCase()).toContain('absent from this supplied dataset');
    expect(issue?.actionTaken.toLowerCase()).toContain('not as proof');
  });

  it('excludes revised filing S1171 from ordinary late-filing warnings while retaining S1129', () => {
    const { processed } = loadProcessed();
    const timingIssues = processed.issues.filter((i) => i.rule === 'filing_timing');
    expect(timingIssues.some((i) => i.affectedRecords.includes('S1129'))).toBe(true);
    expect(timingIssues.some((i) => i.affectedRecords.includes('S1171'))).toBe(false);

    const fy21 = processed.yearlySeries.find((y) => y.financialYear === '2021-22');
    expect(fy21?.sourceId).toBe('S1171');
    expect(fy21?.isLateTimingNote).toBe(false);
    expect(fy21?.supersededSourceIds).toEqual(['S1166']);
  });

  it('applies unified unusual-change rule to both revenue and profit on comparable full years', () => {
    const { processed } = loadProcessed();
    const unusual = processed.issues.filter((i) => i.rule === 'unusual_change');

    // FY2018-19 revenue (+122.7%) and profit (+343.9%) both exceed 100%
    expect(unusual.some((i) => i.title.includes('revenue') && i.affectedYears.includes('2018-19'))).toBe(true);
    expect(unusual.some((i) => i.title.includes('profit') && i.affectedYears.includes('2018-19'))).toBe(true);

    // FY2019-20 profit transition (18.2 to -22.6) flagged in absolute terms, no %
    const transition = unusual.find((i) => i.affectedYears.includes('2019-20') && i.title.toLowerCase().includes('transition'));
    expect(transition).toBeDefined();
    expect(transition?.whatHappened).toContain('moved from profit of ₹18.2 lakh to loss of ₹22.6 lakh');
    expect(transition?.whatHappened).not.toContain('%');

    // FY2017-18 (prior year FY2016-17 is part-year) excluded from unusual_change
    expect(unusual.some((i) => i.affectedYears.includes('2017-18') && !i.affectedYears.includes('2018-19'))).toBe(false);
  });
});

describe('isMagnitudeOutlier boundary behaviour', () => {
  it('flags exact 20x upper threshold and values above it, not immediately below', () => {
    expect(OUTLIER_THRESHOLD_FACTOR).toBe(20);
    expect(isMagnitudeOutlier(2000, [100]).isOutlier).toBe(true);
    expect(isMagnitudeOutlier(2001, [100]).isOutlier).toBe(true);
    expect(isMagnitudeOutlier(1999, [100]).isOutlier).toBe(false);
  });

  it('flags exact 1/20 lower boundary and values below it, not immediately above', () => {
    expect(isMagnitudeOutlier(5, [100]).isOutlier).toBe(true);
    expect(isMagnitudeOutlier(4.99, [100]).isOutlier).toBe(true);
    expect(isMagnitudeOutlier(5.01, [100]).isOutlier).toBe(false);
  });

  it('handles zero, negative, and missing neighbours safely without throwing', () => {
    expect(isMagnitudeOutlier(100, []).isOutlier).toBe(false);
    expect(isMagnitudeOutlier(100, [0, 0]).isOutlier).toBe(false);
    expect(isMagnitudeOutlier(100, [-50, -10]).isOutlier).toBe(false);
    expect(isMagnitudeOutlier(0, [100, 120]).isOutlier).toBe(false);
  });

  it('ignores part-year neighbours when checking outliers in processFilings', () => {
    const doc: RawFilingsDocument = {
      note: 'Synthetic test',
      company: 'Test Co',
      filings: [
        { id: 'I1', form: 'Incorporation', filed: '2019-09-01', financial_year: null, directors: ['A'], capital_inr: 100000 },
        { id: 'A1', form: 'Accounts', filed: '2020-10-20', financial_year: '2019-20', unit: 'lakhs', revenue: 1, profit: 0.1 },
        { id: 'A2', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A3', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 110, profit: 12 },
      ],
    };
    const processed = processFilings(doc);
    // FY2020-21 must NOT be flagged against part-year FY2019-20 (1 lakh)
    expect(processed.uncertainYears).not.toContain('2020-21');
    expect(processed.uncertainYears).not.toContain('2021-22');
  });

  it('documents endpoint behaviour when two adjacent extreme outliers appear at end of series', () => {
    // Both 2023-24 (5) and 2024-25 (5) are 1/100th of normal neighbours (500, 520).
    // Current single-pass neighbour median compares 2024-25 to [5, 520] -> median 262.5 -> 5/262.5 = 0.019 (flagged).
    const doc: RawFilingsDocument = {
      note: 'Synthetic test',
      company: 'Test Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 480, profit: 40 },
        { id: 'A2', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 500, profit: 45 },
        { id: 'A3', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 520, profit: 50 },
        { id: 'A4', form: 'Accounts', filed: '2024-10-20', financial_year: '2023-24', unit: 'lakhs', revenue: 5, profit: 0.5 },
        { id: 'A5', form: 'Accounts', filed: '2025-10-20', financial_year: '2024-25', unit: 'lakhs', revenue: 5, profit: 0.5 },
      ],
    };
    const processed = processFilings(doc);
    expect(processed.uncertainYears).toContain('2024-25');
    // Known limitation: 2023-24 has neighbours [520, 5] -> median 262.5 -> 5/262.5 = 0.019 (also flagged).
    expect(processed.uncertainYears).toContain('2023-24');
  });
});

describe('null or omitted Accounts revenue and profit handling', () => {
  it('accepts null or omitted revenue, raises a finding, and omits dependent revenue YoY only', () => {
    const doc = {
      note: 'demo',
      company: 'MissingRev Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: null, profit: 12 },
        { id: 'A3', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 150, profit: 15 },
      ],
    };
    const validated = validateFilingsDocument(doc);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const processed = processFilings(validated.data);
    const fy21 = processed.yearlySeries.find((y) => y.financialYear === '2021-22');
    const fy22 = processed.yearlySeries.find((y) => y.financialYear === '2022-23');
    expect(fy21?.revenueLakhs).toBeNull();
    expect(fy21?.revenueYoY.kind).toBe('unavailable');
    expect(fy21?.profitYoY.kind).toBe('percentage');
    expect(fy22?.revenueYoY.kind).toBe('unavailable');
    expect(fy22?.profitYoY.kind).toBe('percentage');
    expect(
      processed.issues.some((i) => i.rule === 'missing_accounts' && i.title.toLowerCase().includes('revenue')),
    ).toBe(true);
  });

  it('accepts null or omitted profit, raises a finding, and omits dependent profit YoY only', () => {
    const doc = {
      note: 'demo',
      company: 'MissingProf Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 120 },
        { id: 'A3', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 150, profit: 15 },
      ],
    };
    const validated = validateFilingsDocument(doc);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const processed = processFilings(validated.data);
    const fy21 = processed.yearlySeries.find((y) => y.financialYear === '2021-22');
    const fy22 = processed.yearlySeries.find((y) => y.financialYear === '2022-23');
    expect(fy21?.profitLakhs).toBeNull();
    expect(fy21?.profitYoY.kind).toBe('unavailable');
    expect(fy21?.revenueYoY.kind).toBe('percentage');
    expect(fy22?.profitYoY.kind).toBe('unavailable');
    expect(fy22?.revenueYoY.kind).toBe('percentage');
    expect(
      processed.issues.some((i) => i.rule === 'missing_accounts' && i.title.toLowerCase().includes('profit')),
    ).toBe(true);
  });

  it('still rejects non-numeric text for revenue and profit', () => {
    expect(
      validateFilingsDocument({
        note: 'demo',
        company: 'BadText Co',
        filings: [
          { id: 'A1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 'oops', profit: 'bad' },
        ],
      }).ok,
    ).toBe(false);
  });

  it('handles a revised filing with missing revenue without showing zero or borrowing original', () => {
    const doc = {
      note: 'demo',
      company: 'RevMissRev Co',
      filings: [
        { id: 'R1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 100, profit: 12 },
        { id: 'R2', form: 'Accounts', filed: '2022-12-10', financial_year: '2021-22', unit: 'lakhs', revenue: null, profit: 14, note: 'Revised' },
      ],
    };
    const validated = validateFilingsDocument(doc);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const processed = processFilings(validated.data);
    const fy = processed.yearlySeries.find((y) => y.financialYear === '2021-22');
    expect(fy?.sourceId).toBe('R2');
    expect(fy?.revenueLakhs).toBeNull();
    expect(fy?.profitLakhs).toBe(14);

    const revIssue = processed.issues.find((i) => i.rule === 'revision');
    expect(revIssue?.whatHappened).toContain('revenue Missing');
    expect(revIssue?.whatHappened).not.toContain('revenue ₹0');
    expect(revIssue?.whatHappened).toContain('omits revenue (present in R1)');
    expect(revIssue?.actionTaken).toContain('never borrowed');

    const r1 = processed.normalRecords.find((r) => r.sourceId === 'R1');
    const r2 = processed.normalRecords.find((r) => r.sourceId === 'R2');
    expect(r1?.revenueLakhs).toBe(100);
    expect(r2?.revenueLakhs).toBeNull();
    expect(r2?.reason).toContain('never borrowed');
  });

  it('handles a revised filing with missing profit without showing zero or borrowing original', () => {
    const doc = {
      note: 'demo',
      company: 'RevMissProf Co',
      filings: [
        { id: 'R1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 100, profit: 12 },
        { id: 'R2', form: 'Accounts', filed: '2022-12-10', financial_year: '2021-22', unit: 'lakhs', revenue: 110, note: 'Revised' },
      ],
    };
    const validated = validateFilingsDocument(doc);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const processed = processFilings(validated.data);
    const fy = processed.yearlySeries.find((y) => y.financialYear === '2021-22');
    expect(fy?.sourceId).toBe('R2');
    expect(fy?.revenueLakhs).toBe(110);
    expect(fy?.profitLakhs).toBeNull();

    const revIssue = processed.issues.find((i) => i.rule === 'revision');
    expect(revIssue?.whatHappened).toContain('profit Missing');
    expect(revIssue?.whatHappened).not.toContain('profit ₹0');
    expect(revIssue?.whatHappened).toContain('omits profit (present in R1)');
    expect(revIssue?.actionTaken).toContain('never borrowed');

    const r1 = processed.normalRecords.find((r) => r.sourceId === 'R1');
    const r2 = processed.normalRecords.find((r) => r.sourceId === 'R2');
    expect(r1?.profitLakhs).toBe(12);
    expect(r2?.profitLakhs).toBeNull();
    expect(r2?.reason).toContain('never borrowed');
  });

  it('marks conflicting accounts with no revised marker as uncertain and excludes from growth', () => {
    const doc = {
      note: 'demo',
      company: 'UnmarkedConflict Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'C1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 120, profit: 12 },
        { id: 'C2', form: 'Accounts', filed: '2022-11-10', financial_year: '2021-22', unit: 'lakhs', revenue: 135, profit: 15 },
        { id: 'A3', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 150, profit: 18 },
      ],
    };
    const validated = validateFilingsDocument(doc);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const processed = processFilings(validated.data);
    expect(processed.uncertainYears).toContain('2021-22');
    const fy21 = processed.yearlySeries.find((y) => y.financialYear === '2021-22');
    const fy22 = processed.yearlySeries.find((y) => y.financialYear === '2022-23');
    expect(fy21?.status).toBe('uncertain');
    expect(fy21?.plotInChart).toBe(false);
    expect(fy21?.revenueYoY.kind).toBe('unavailable');
    expect(fy22?.revenueYoY.kind).toBe('unavailable');
    expect(fy22?.profitYoY.kind).toBe('unavailable');
    expect(processed.normalRecords.filter((r) => r.sourceId === 'C1' || r.sourceId === 'C2').every((r) => r.action === 'uncertain')).toBe(true);
    expect(processed.issues.some((i) => i.rule === 'revision' && i.disposition === 'uncertain')).toBe(true);
  });

  it('never replaces missing profit with ₹0 in outlier findings or traces', () => {
    const doc = {
      note: 'demo',
      company: 'OutlierNullProf Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 500, profit: 50 },
        { id: 'A2', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 5, profit: null },
        { id: 'A3', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 600, profit: 60 },
      ],
    };
    const validated = validateFilingsDocument(doc);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const processed = processFilings(validated.data);
    const issue = processed.issues.find((i) => i.rule === 'magnitude_outlier');
    expect(issue?.whatHappened).toContain('profit Missing');
    expect(issue?.whatHappened).not.toContain('₹0');
    const a2 = processed.normalRecords.find((r) => r.sourceId === 'A2');
    const outlierTrace = a2?.traces.find((t) => t.action === 'uncertain');
    expect(outlierTrace?.originalValue).toContain('profit Missing');
    expect(outlierTrace?.originalValue).not.toContain('₹0');
  });
});
