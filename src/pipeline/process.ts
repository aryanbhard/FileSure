import { calculateProfitYoY, calculateRevenueYoY } from './metrics';
import {
  OUTLIER_HEURISTIC_RATIONALE,
  OUTLIER_THRESHOLD_FACTOR,
  UNUSUAL_GROWTH_THRESHOLD_PERCENT,
  buildDuplicateSignature,
  convertToLakhs,
  findModalFilingMonth,
  formatFinancialYearFromStart,
  formatInr,
  formatLakhs,
  formatMonthName,
  formatProfit,
  getFinancialYearForDate,
  inrToLakhs,
  isDateAfterFyStart,
  isMagnitudeOutlier,
  isRevisedAccountsNote,
  normaliseDate,
  parseFinancialYearStart,
} from './rules';
import type {
  AccountsFiling,
  DataIssue,
  HandlingAction,
  LoanConsistencyRecord,
  NormalisedFiling,
  ProcessedFilings,
  RawFilingsDocument,
  TimelineEvent,
  ValueTrace,
  YearlyFinancialRecord,
  YearStatus,
} from './types';

function formatDisplayDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthLabel = monthNames[Number(m) - 1] ?? m;
  return `${Number(d)} ${monthLabel} ${y}`;
}

export function processFilings(rawDoc: RawFilingsDocument): ProcessedFilings {
  const issues: DataIssue[] = [];
  let issueSeq = 1;
  const pushIssue = (issue: Omit<DataIssue, 'id'>): void => {
    issues.push({
      id: `ISSUE-${String(issueSeq++).padStart(2, '0')}`,
      ...issue,
    });
  };

  // Pass 1: Normalise dates & detect exact duplicates after normalisation.
  const seenSignatures = new Map<string, number>();
  const duplicateRowIndices = new Set<number>();
  const duplicatePairs: { first: NormalisedFiling; duplicate: NormalisedFiling }[] = [];

  const stageOne: NormalisedFiling[] = rawDoc.filings.map((raw, rowIndex) => {
    const { normalised: normalisedDate, changed: dateWasNormalised } = normaliseDate(raw.filed);
    const sig = buildDuplicateSignature(raw, normalisedDate);
    const firstRowIdx = seenSignatures.get(sig);
    const isDuplicate = firstRowIdx !== undefined;

    if (isDuplicate) {
      duplicateRowIndices.add(rowIndex);
    } else {
      seenSignatures.set(sig, rowIndex);
    }

    const traces: ValueTrace[] = [];
    if (dateWasNormalised) {
      traces.push({
        sourceId: raw.id,
        originalValue: raw.filed,
        originalUnit: 'date (DD/MM/YYYY)',
        normalisedValue: normalisedDate,
        action: 'corrected',
        reason: 'Filing date format normalised to ISO YYYY-MM-DD; original string retained.',
      });
    }

    let originalUnit: NormalisedFiling['originalUnit'] = 'none';
    let originalRevenue: number | null = null;
    let originalProfit: number | null = null;
    let revenueLakhs: number | null = null;
    let profitLakhs: number | null = null;
    let amountInr: number | null = null;
    let amountLakhs: number | null = null;
    let action: HandlingAction = dateWasNormalised ? 'corrected' : 'retained';
    let reason = dateWasNormalised
      ? 'Date format normalised to ISO YYYY-MM-DD.'
      : 'Retained as supplied.';

    if (raw.form === 'Accounts') {
      originalUnit = raw.unit;
      originalRevenue = typeof raw.revenue === 'number' ? raw.revenue : null;
      originalProfit = typeof raw.profit === 'number' ? raw.profit : null;
      revenueLakhs = originalRevenue !== null ? convertToLakhs(originalRevenue, raw.unit) : null;
      profitLakhs = originalProfit !== null ? convertToLakhs(originalProfit, raw.unit) : null;

      if (raw.unit !== 'lakhs' && (revenueLakhs !== null || profitLakhs !== null)) {
        action = 'corrected';
        reason = `Converted from ${raw.unit} to lakhs for consistent comparison.`;
        const origParts: string[] = [];
        const normParts: string[] = [];
        if (originalRevenue !== null && revenueLakhs !== null) {
          origParts.push(`Revenue ${formatInr(originalRevenue)}`);
          normParts.push(`Revenue ₹${formatLakhs(revenueLakhs)} lakh`);
        } else {
          origParts.push('Revenue missing');
          normParts.push('Revenue missing');
        }
        if (originalProfit !== null && profitLakhs !== null) {
          origParts.push(`Profit ${formatInr(originalProfit)}`);
          normParts.push(`${profitLakhs < 0 ? '' : 'Profit '}${formatProfit(profitLakhs)}`);
        } else {
          origParts.push('Profit missing');
          normParts.push('Profit missing');
        }
        traces.push({
          sourceId: raw.id,
          originalValue: origParts.join(', '),
          originalUnit: raw.unit,
          normalisedValue: normParts.join(', '),
          action: 'corrected',
          reason: `Deterministic unit conversion from ${raw.unit} to lakhs (1 crore = 100 lakhs = 10,000,000 rupees).`,
        });
      }
    } else if (raw.form === 'Incorporation') {
      originalUnit = 'inr';
      amountInr = raw.capital_inr;
      amountLakhs = inrToLakhs(raw.capital_inr);
    } else if (raw.form === 'Share allotment') {
      originalUnit = 'inr';
      amountInr = raw.raised_inr;
      amountLakhs = inrToLakhs(raw.raised_inr);
    } else if (raw.form === 'Loan registered' || raw.form === 'Loan repaid') {
      originalUnit = 'inr';
      amountInr = raw.amount_inr;
      amountLakhs = inrToLakhs(raw.amount_inr);
    }

    if (isDuplicate) {
      action = 'excluded';
      reason = 'Exact duplicate after date-format normalisation; counted once, raw row kept for audit.';
      traces.push({
        sourceId: raw.id,
        originalValue: `${raw.form} (${raw.filed})`,
        originalUnit: originalUnit === 'none' ? 'record' : originalUnit,
        normalisedValue: 'Excluded duplicate copy',
        action: 'excluded',
        reason,
      });
    }

    return {
      rowIndex,
      sourceId: raw.id,
      form: raw.form,
      originalDate: raw.filed,
      normalisedDate,
      dateWasNormalised,
      financialYear: raw.financial_year,
      action,
      reason,
      isDuplicate,
      isSuperseded: false,
      isPartYear: false,
      isUncertain: false,
      isIncludedInSeries: false,
      originalUnit,
      originalRevenue,
      originalProfit,
      revenueLakhs,
      profitLakhs,
      amountInr,
      amountLakhs,
      note: raw.note ?? null,
      raw,
      traces,
    };
  });

  // Track duplicate pairs & record date-format and duplicate issues.
  for (const row of stageOne) {
    if (row.dateWasNormalised) {
      pushIssue({
        rule: 'date_format',
        severity: 'low',
        title: `Non-ISO date format in ${row.sourceId}`,
        whatHappened: `Filing ${row.sourceId} (${row.form}) used date "${row.originalDate}" instead of ISO YYYY-MM-DD.`,
        affectedYears: row.financialYear ? [row.financialYear] : [],
        affectedRecords: [row.sourceId],
        whyItMatters: 'Inconsistent date formats can break chronological sorting and duplicate matching.',
        actionTaken: `Normalised to "${row.normalisedDate}" while preserving "${row.originalDate}" in the audit trail.`,
        disposition: 'corrected',
      });
    }
    if (row.isDuplicate) {
      const sig = buildDuplicateSignature(row.raw, row.normalisedDate);
      const firstIdx = seenSignatures.get(sig);
      const first = firstIdx !== undefined ? stageOne[firstIdx] : undefined;
      if (first) {
        duplicatePairs.push({ first, duplicate: row });
      }
      pushIssue({
        rule: 'duplicate',
        severity: 'medium',
        title: `Duplicate filing record ${row.sourceId}`,
        whatHappened: first
          ? `${row.sourceId} appears twice for FY${row.financialYear ?? 'n/a'} with identical figures after date normalisation ("${first.originalDate}" and "${row.originalDate}").`
          : `${row.sourceId} appears more than once with identical normalised details.`,
        affectedYears: row.financialYear ? [row.financialYear] : [],
        affectedRecords: [row.sourceId],
        whyItMatters: 'Counting the same filing twice would distort filing counts and timeline records.',
        actionTaken: 'Counted once in analysis and retained both raw rows in the handling audit table.',
        disposition: 'excluded',
      });
    }
  }

  // Record unit conversion & missing-value issues (for unique Accounts filings only).
  for (const row of stageOne) {
    if (!row.isDuplicate && row.raw.form === 'Accounts') {
      const missingFields: string[] = [];
      if (row.revenueLakhs === null) missingFields.push('revenue');
      if (row.profitLakhs === null) missingFields.push('profit');

      if (missingFields.length > 0) {
        const missingLabel = missingFields.join(' and ');
        pushIssue({
          rule: 'missing_accounts',
          severity: 'high',
          title: `Missing ${missingLabel} in FY${row.raw.financial_year} (${row.sourceId})`,
          whatHappened: `FY${row.raw.financial_year} accounts (${row.sourceId}) omitted or provided null for ${missingLabel}.`,
          affectedYears: [row.raw.financial_year],
          affectedRecords: [row.sourceId],
          whyItMatters: `Year-on-year ${missingLabel} figures that depend on this year cannot be calculated reliably without estimating values.`,
          actionTaken: `Marked ${missingLabel} as missing with no interpolation; excluded dependent year-on-year calculations.`,
          disposition: 'excluded',
        });
      }

      if (row.raw.unit !== 'lakhs' && (row.revenueLakhs !== null || row.profitLakhs !== null)) {
        const factorNote =
          row.raw.unit === 'rupees' ? 'divided by 100,000' : 'multiplied by 100';
        const origSummary = [
          row.originalRevenue !== null ? `revenue of ${formatInr(row.originalRevenue)}` : 'revenue missing',
          row.originalProfit !== null ? `profit of ${formatInr(row.originalProfit)}` : 'profit missing',
        ].join(' and ');
        const normSummary = [
          row.revenueLakhs !== null ? `revenue ₹${formatLakhs(row.revenueLakhs)} lakh` : 'revenue missing',
          row.profitLakhs !== null ? `${row.profitLakhs < 0 ? 'loss' : 'profit'} ₹${formatLakhs(Math.abs(row.profitLakhs))} lakh` : 'profit missing',
        ].join(', ');
        pushIssue({
          rule: 'unit_conversion',
          severity: 'low',
          title: `Unit conversion from ${row.raw.unit} to lakhs (${row.sourceId})`,
          whatHappened: `FY${row.raw.financial_year} accounts (${row.sourceId}) reported ${origSummary} in ${row.raw.unit}.`,
          affectedYears: [row.raw.financial_year],
          affectedRecords: [row.sourceId],
          whyItMatters: 'Comparing rupees, lakhs, and crores directly without conversion creates major misinterpretations.',
          actionTaken: `Converted to lakhs (${factorNote}): ${normSummary}. Original values and units preserved.`,
          disposition: 'corrected',
        });
      }
    }
  }

  // Find incorporation date (if present) for part-year detection.
  const incorporation = stageOne.find((r) => !r.isDuplicate && r.raw.form === 'Incorporation');
  const incorporationFy = incorporation ? getFinancialYearForDate(incorporation.normalisedDate) : null;

  // Pass 2: Group unique Accounts filings by financial year and resolve revisions.
  const uniqueAccounts = stageOne.filter((r) => !r.isDuplicate && r.raw.form === 'Accounts');
  const accountsByYear = new Map<string, NormalisedFiling[]>();
  for (const acc of uniqueAccounts) {
    const fy = (acc.raw as AccountsFiling).financial_year;
    const list = accountsByYear.get(fy) ?? [];
    list.push(acc);
    accountsByYear.set(fy, list);
  }

  const selectedAccountByYear = new Map<string, NormalisedFiling>();
  const supersededByYear = new Map<string, NormalisedFiling[]>();
  const conflictUncertainYears = new Set<string>();
  const mutableRows: NormalisedFiling[] = stageOne.map((r) => ({ ...r, traces: [...r.traces] }));

  const fmtMetric = (v: number | null): string =>
    v === null ? 'Missing' : `₹${formatLakhs(v)} lakh`;
  const fmtProfit = (v: number | null): string =>
    v === null ? 'profit Missing' : `${v < 0 ? 'loss' : 'profit'} ₹${formatLakhs(Math.abs(v))} lakh`;

  for (const [fy, candidates] of accountsByYear.entries()) {
    if (candidates.length === 1 && candidates[0]) {
      selectedAccountByYear.set(fy, candidates[0]);
      continue;
    }

    const hasRevisedMarker = candidates.some((c) => isRevisedAccountsNote(c.raw.note));
    if (!hasRevisedMarker) {
      // Conflicting Accounts filings with no "Revised" marker cannot be resolved automatically.
      // Mark the year uncertain and exclude it from charts and YoY growth.
      conflictUncertainYears.add(fy);
      const representative = [...candidates].sort((a, b) =>
        b.normalisedDate.localeCompare(a.normalisedDate),
      )[0];
      if (representative) {
        selectedAccountByYear.set(fy, representative);
      }

      for (const cand of candidates) {
        const row = mutableRows[cand.rowIndex];
        if (row) {
          mutableRows[cand.rowIndex] = {
            ...row,
            isUncertain: true,
            action: 'uncertain',
            reason: `Conflicting FY${fy} Accounts filings with no "Revised" marker; kept visible and marked uncertain.`,
            traces: [
              ...row.traces,
              {
                sourceId: cand.sourceId,
                originalValue: `Revenue ${fmtMetric(cand.revenueLakhs)}, ${fmtProfit(cand.profitLakhs)}`,
                originalUnit: cand.originalUnit,
                normalisedValue: 'Flagged uncertain (unmarked conflict)',
                action: 'uncertain',
                reason: `Multiple Accounts filings exist for FY${fy} with no "Revised" marker; cannot choose one reliably.`,
              },
            ],
          };
        }
      }

      const listText = candidates
        .map(
          (c) =>
            `${c.sourceId} (revenue ${fmtMetric(c.revenueLakhs)}, ${fmtProfit(c.profitLakhs)}, filed ${c.normalisedDate})`,
        )
        .join(', ');

      pushIssue({
        rule: 'revision',
        severity: 'high',
        title: `Conflicting unmarked accounts for FY${fy}`,
        whatHappened: `FY${fy} has multiple differing Accounts filings with no "Revised" marker: ${listText}.`,
        affectedYears: [fy],
        affectedRecords: candidates.map((c) => c.sourceId),
        whyItMatters: 'Without a revision marker, selecting one filing over another would silently guess which figures are authoritative.',
        actionTaken: `Retained all ${candidates.length} filings in the audit trail, marked FY${fy} uncertain, and excluded it from charts and YoY growth.`,
        disposition: 'uncertain',
      });
      continue;
    }

    const sorted = [...candidates].sort((a, b) => {
      const aRev = isRevisedAccountsNote(a.raw.note) ? 1 : 0;
      const bRev = isRevisedAccountsNote(b.raw.note) ? 1 : 0;
      if (aRev !== bRev) {
        return bRev - aRev;
      }
      return b.normalisedDate.localeCompare(a.normalisedDate);
    });

    const chosen = sorted[0];
    const superseded = sorted.slice(1);
    if (!chosen) {
      continue;
    }

    selectedAccountByYear.set(fy, chosen);
    supersededByYear.set(fy, superseded);

    const omittedFromSuperseded: string[] = [];
    for (const old of superseded) {
      if (chosen.revenueLakhs === null && old.revenueLakhs !== null) {
        omittedFromSuperseded.push(`revenue (present in ${old.sourceId})`);
      }
      if (chosen.profitLakhs === null && old.profitLakhs !== null) {
        omittedFromSuperseded.push(`profit (present in ${old.sourceId})`);
      }
    }
    const omissionNote =
      omittedFromSuperseded.length > 0
        ? ` The revised filing omits ${omittedFromSuperseded.join(' and ')}; superseded values are never borrowed into the revised filing.`
        : '';

    const chosenRow = mutableRows[chosen.rowIndex];
    if (chosenRow) {
      const noteText = chosen.note ? ` (marked "${chosen.note}")` : '';
      mutableRows[chosen.rowIndex] = {
        ...chosenRow,
        reason: `${chosenRow.reason} Selected as the latest revised accounts for FY${fy}${noteText}.${omissionNote}`.trim(),
      };
    }

    for (const old of superseded) {
      const oldRow = mutableRows[old.rowIndex];
      if (oldRow) {
        mutableRows[old.rowIndex] = {
          ...oldRow,
          isSuperseded: true,
          action: 'excluded',
          reason: `Superseded by revised FY${fy} filing ${chosen.sourceId}; kept visible for comparison.${omissionNote}`,
          traces: [
            ...oldRow.traces,
            {
              sourceId: old.sourceId,
              originalValue: `Revenue ${fmtMetric(old.revenueLakhs)}, ${fmtProfit(old.profitLakhs)}`,
              originalUnit: old.originalUnit,
              normalisedValue: `Superseded by ${chosen.sourceId}`,
              action: 'excluded',
              reason: `Replaced in primary series by revised accounts ${chosen.sourceId}.${omissionNote}`,
            },
          ],
        };
      }
    }

    const oldListText = superseded
      .map(
        (s) =>
          `${s.sourceId} (revenue ${fmtMetric(s.revenueLakhs)}, ${fmtProfit(s.profitLakhs)})`,
      )
      .join(', ');
    pushIssue({
      rule: 'revision',
      severity: 'medium',
      title: `Competing original and revised accounts for FY${fy}`,
      whatHappened: `FY${fy} has multiple Accounts filings: ${oldListText} and ${chosen.sourceId} (revenue ${fmtMetric(chosen.revenueLakhs)}, ${fmtProfit(chosen.profitLakhs)}${chosen.note ? `, note: "${chosen.note}"` : ''}).${omissionNote}`,
      affectedYears: [fy],
      affectedRecords: [...superseded.map((s) => s.sourceId), chosen.sourceId],
      whyItMatters: 'Using the superseded original filing would misstate FY revenue, profit, and subsequent growth.',
      actionTaken: `Selected ${chosen.sourceId} as the authoritative FY${fy} filing and retained ${superseded.map((s) => s.sourceId).join(', ')} in the audit trail as excluded/superseded.${omissionNote}`,
      disposition: 'excluded',
    });
  }

  // Determine full contiguous financial year span.
  const allFyStarts: number[] = [];
  if (incorporationFy) {
    allFyStarts.push(parseFinancialYearStart(incorporationFy));
  }
  for (const r of stageOne) {
    if (r.financialYear) {
      allFyStarts.push(parseFinancialYearStart(r.financialYear));
    }
  }
  const minFyStart = allFyStarts.length > 0 ? Math.min(...allFyStarts) : 0;
  const maxFyStart = allFyStarts.length > 0 ? Math.max(...allFyStarts) : 0;
  const allYears: string[] = [];
  if (allFyStarts.length > 0) {
    for (let y = minFyStart; y <= maxFyStart; y++) {
      allYears.push(formatFinancialYearFromStart(y));
    }
  }

  // Collect annual returns present by FY.
  const annualReturnsByYear = new Set<string>();
  for (const r of stageOne) {
    if (!r.isDuplicate && r.raw.form === 'Annual return') {
      annualReturnsByYear.add(r.raw.financial_year);
    }
  }

  // Pass 3: Detect missing Accounts years & absent Annual returns.
  const missingAccountYears = allYears.filter((fy) => !selectedAccountByYear.has(fy));
  for (const fy of missingAccountYears) {
    pushIssue({
      rule: 'missing_accounts',
      severity: 'high',
      title: `No Accounts filing for FY${fy}`,
      whatHappened: `No Accounts filing exists for FY${fy} in the supplied dataset.`,
      affectedYears: [fy],
      affectedRecords: [],
      whyItMatters: 'Interpolating missing financials invents data, and YoY growth cannot be computed reliably across a gap.',
      actionTaken: 'Left as an explicit gap on charts and tables. No interpolation applied and no YoY growth calculated for the following year.',
      disposition: 'excluded',
    });
  }

  const absentAnnualReturnYears = allYears.filter((fy) => !annualReturnsByYear.has(fy));
  if (absentAnnualReturnYears.length > 0) {
    const presentSorted = [...annualReturnsByYear].sort();
    const gapSpanNote =
      presentSorted.length >= 2
        ? `between FY${presentSorted[0]} and FY${presentSorted[presentSorted.length - 1]} `
        : '';
    pushIssue({
      rule: 'missing_annual_return',
      severity: 'info',
      title: `Annual returns absent from dataset for ${absentAnnualReturnYears.length} financial years`,
      whatHappened: `No Annual return record is present in this dataset for ${absentAnnualReturnYears.map((y) => `FY${y}`).join(', ')}.`,
      affectedYears: absentAnnualReturnYears,
      affectedRecords: [],
      whyItMatters: `Without annual returns in those years, shareholder count changes ${gapSpanNote}cannot be tracked annually.`,
      actionTaken: 'Reported strictly as absent from this supplied dataset — not as proof that filings were missed or unfiled.',
      disposition: 'retained',
    });
  }

  // Pass 4: Part-year incorporation detection.
  const partYearSet = new Set<string>();
  if (incorporation && incorporationFy && selectedAccountByYear.has(incorporationFy)) {
    if (isDateAfterFyStart(incorporation.normalisedDate, incorporationFy)) {
      partYearSet.add(incorporationFy);
      const selected = selectedAccountByYear.get(incorporationFy);
      if (selected) {
        const currentRow = mutableRows[selected.rowIndex];
        if (currentRow) {
          mutableRows[selected.rowIndex] = {
            ...currentRow,
            isPartYear: true,
            reason: `${currentRow.reason} Part-year accounts following incorporation on ${formatDisplayDate(incorporation.normalisedDate)}.`.trim(),
          };
        }
        pushIssue({
          rule: 'part_year',
          severity: 'medium',
          title: `FY${incorporationFy} is a part year (${selected.sourceId})`,
          whatHappened: `The company was incorporated on ${formatDisplayDate(incorporation.normalisedDate)}, after the 1 April start of FY${incorporationFy}.`,
          affectedYears: [incorporationFy],
          affectedRecords: [incorporation.sourceId, selected.sourceId],
          whyItMatters: 'Comparing a shorter initial operating period against a full 12-month following year exaggerates apparent growth.',
          actionTaken: `Retained FY${incorporationFy} figures and flagged the FY${incorporationFy} to next-year comparison as not like for like.`,
          disposition: 'retained',
        });
      }
    }
  }

  // Pass 5: Filing-month timing observation (modal month across selected accounts).
  const selectedAccountsOrdered = allYears
    .map((fy) => selectedAccountByYear.get(fy))
    .filter((r): r is NormalisedFiling => r !== undefined);

  const filingMonths = selectedAccountsOrdered.map((r) => Number(r.normalisedDate.slice(5, 7)));
  const modalFilingMonth = findModalFilingMonth(filingMonths);
  const lateTimingYears = new Set<string>();

  if (modalFilingMonth !== null) {
    const modalMonthName = formatMonthName(modalFilingMonth);
    for (const acc of selectedAccountsOrdered) {
      // Revised filings commonly carry a later submission date by nature of superseding
      // an earlier filing; exclude them from the ordinary late-filing warning rule.
      if (isRevisedAccountsNote(acc.raw.note)) {
        continue;
      }
      const accYear = Number(acc.normalisedDate.slice(0, 4));
      const accMonth = Number(acc.normalisedDate.slice(5, 7));
      const fyStart = parseFinancialYearStart((acc.raw as AccountsFiling).financial_year);
      const expectedFilingYear = fyStart + 1;
      const isLaterThanModal =
        accYear > expectedFilingYear || (accYear === expectedFilingYear && accMonth > modalFilingMonth);

      if (isLaterThanModal) {
        const fy = (acc.raw as AccountsFiling).financial_year;
        lateTimingYears.add(fy);
        pushIssue({
          rule: 'filing_timing',
          severity: 'info',
          title: `Later filing month for FY${fy} accounts (${acc.sourceId})`,
          whatHappened: `${acc.sourceId} was filed in ${formatMonthName(accMonth)} ${accYear} (${acc.normalisedDate}), later than the usual ${modalMonthName} pattern observed in this dataset.`,
          affectedYears: [fy],
          affectedRecords: [acc.sourceId],
          whyItMatters: 'Timing shifts can reflect reporting extensions or administrative delays and are worth noting factually.',
          actionTaken: 'Retained the record and noted the later filing month neutrally without alleging any regulatory breach.',
          disposition: 'retained',
        });
      }
    }
  }

  // Pass 6: Magnitude outlier screening heuristic (20-fold ratio against surrounding valid years).
  // Compare each year against its closest valid non-part-year neighbours. At the start or end
  // of the series (where only one side exists), inspect up to 2 neighbours on that side and
  // compare against the overall series median as a tie-breaker so a single anomalous neighbour
  // cannot falsely flag a valid endpoint year.
  const uncertainYearsSet = new Set<string>(conflictUncertainYears);
  const outlierCandidates: { fy: string; acc: NormalisedFiling; ratio: number; median: number }[] = [];

  for (let i = 0; i < allYears.length; i++) {
    const fy = allYears[i];
    if (!fy) continue;
    const acc = selectedAccountByYear.get(fy);
    if (!acc || acc.revenueLakhs === null) continue;

    const prevNeighbours: number[] = [];
    for (let j = i - 1; j >= 0 && prevNeighbours.length < 2; j--) {
      const prevFy = allYears[j];
      if (prevFy && !partYearSet.has(prevFy)) {
        const prevAcc = selectedAccountByYear.get(prevFy);
        if (prevAcc && prevAcc.revenueLakhs !== null) {
          prevNeighbours.push(prevAcc.revenueLakhs);
        }
      }
    }
    const nextNeighbours: number[] = [];
    for (let j = i + 1; j < allYears.length && nextNeighbours.length < 2; j++) {
      const nextFy = allYears[j];
      if (nextFy && !partYearSet.has(nextFy)) {
        const nextAcc = selectedAccountByYear.get(nextFy);
        if (nextAcc && nextAcc.revenueLakhs !== null) {
          nextNeighbours.push(nextAcc.revenueLakhs);
        }
      }
    }

    const neighbours: number[] =
      prevNeighbours.length > 0 && nextNeighbours.length > 0
        ? [prevNeighbours[0]!, nextNeighbours[0]!]
        : [...prevNeighbours, ...nextNeighbours];

    const check = isMagnitudeOutlier(acc.revenueLakhs, neighbours, OUTLIER_THRESHOLD_FACTOR);
    if (check.isOutlier && check.ratioToMedian !== null && check.median !== null) {
      outlierCandidates.push({
        fy,
        acc,
        ratio: check.ratioToMedian,
        median: check.median,
      });
    }
  }

  for (const outlier of outlierCandidates) {
    uncertainYearsSet.add(outlier.fy);
    const pctOfMedian = (outlier.ratio * 100).toFixed(1);
    const currentRow = mutableRows[outlier.acc.rowIndex];
    if (currentRow) {
      mutableRows[outlier.acc.rowIndex] = {
        ...currentRow,
        isUncertain: true,
        action: 'uncertain',
        reason: `Revenue ₹${formatLakhs(outlier.acc.revenueLakhs ?? 0)} lakh is ~${pctOfMedian}% of neighbouring valid years' median (₹${formatLakhs(outlier.median)} lakh). Kept original and excluded from charts and growth; never auto-adjusted.`,
        traces: [
          ...currentRow.traces,
          {
            sourceId: outlier.acc.sourceId,
            originalValue: `Revenue ${fmtMetric(outlier.acc.revenueLakhs)}, ${fmtProfit(outlier.acc.profitLakhs)}`,
            originalUnit: outlier.acc.originalUnit,
            normalisedValue: 'Retained verbatim (flagged uncertain)',
            action: 'uncertain',
            reason: `Triggered ${OUTLIER_THRESHOLD_FACTOR}-fold magnitude screening heuristic (~${pctOfMedian}% of neighbours). Excluded from charts and YoY growth without multiplying by 100.`,
          },
        ],
      };
    }

    pushIssue({
      rule: 'magnitude_outlier',
      severity: 'high',
      title: `Possible scale/unit anomaly in FY${outlier.fy} (${outlier.acc.sourceId})`,
      whatHappened: `FY${outlier.fy} reports revenue of ${fmtMetric(outlier.acc.revenueLakhs)} and ${fmtProfit(outlier.acc.profitLakhs)} (labelled "${outlier.acc.originalUnit}"), about ${pctOfMedian}% of neighbouring years' median (₹${formatLakhs(outlier.median)} lakh).`,
      affectedYears: [outlier.fy],
      affectedRecords: [outlier.acc.sourceId],
      whyItMatters: `A drop of this magnitude may reflect a unit-label mismatch (for example, crores entered as lakhs), though the ${OUTLIER_THRESHOLD_FACTOR}-fold threshold is only a screening heuristic and not proof of error. Plotting or calculating YoY growth through it would create misleading spikes.`,
      actionTaken: 'Retained the original reported values, marked the year uncertain, excluded it from chart plots and YoY growth (including the following year), and did not multiply by 100.',
      disposition: 'uncertain',
    });
  }

  // Pass 7: Loan registration vs repayment chronological order check.
  const loanGroups = new Map<
    string,
    {
      lender: string;
      amountInr: number;
      registered: NormalisedFiling | null;
      repaid: NormalisedFiling | null;
    }
  >();

  for (const r of stageOne) {
    if (r.isDuplicate) continue;
    if (r.raw.form === 'Loan registered' || r.raw.form === 'Loan repaid') {
      const key = `${r.raw.lender}|${r.raw.amount_inr}`;
      const existing = loanGroups.get(key) ?? {
        lender: r.raw.lender,
        amountInr: r.raw.amount_inr,
        registered: null,
        repaid: null,
      };
      if (r.raw.form === 'Loan registered') {
        existing.registered = r;
      } else {
        existing.repaid = r;
      }
      loanGroups.set(key, existing);
    }
  }

  const loanRecords: LoanConsistencyRecord[] = [];
  const conflictingLoanIds = new Set<string>();

  for (const group of loanGroups.values()) {
    const regDate = group.registered?.normalisedDate ?? null;
    const repDate = group.repaid?.normalisedDate ?? null;
    const hasConflict = Boolean(regDate && repDate && repDate < regDate);
    const amountLakhs = inrToLakhs(group.amountInr);

    let statusText = 'Status not determined from supplied records.';
    if (hasConflict) {
      statusText =
        'Uncertain — repayment date precedes registration date. Cannot conclude whether the loan is repaid or outstanding.';
      if (group.registered) conflictingLoanIds.add(group.registered.sourceId);
      if (group.repaid) conflictingLoanIds.add(group.repaid.sourceId);

      for (const lr of [group.registered, group.repaid]) {
        if (!lr) continue;
        const row = mutableRows[lr.rowIndex];
        if (row) {
          mutableRows[lr.rowIndex] = {
            ...row,
            isUncertain: true,
            action: 'uncertain',
            reason: `Repayment (${repDate}) precedes registration (${regDate}) for ${group.lender} ₹${formatLakhs(amountLakhs)} lakh.`,
            traces: [
              ...row.traces,
              {
                sourceId: lr.sourceId,
                originalValue: `${lr.form} on ${lr.originalDate}`,
                originalUnit: 'date',
                normalisedValue: 'Flagged uncertain (date-order conflict)',
                action: 'uncertain',
                reason: statusText,
              },
            ],
          };
        }
      }

      pushIssue({
        rule: 'loan_date_order',
        severity: 'high',
        title: `Contradictory loan dates (${group.registered?.sourceId ?? '?'} / ${group.repaid?.sourceId ?? '?'})`,
        whatHappened: `For the ₹${formatLakhs(amountLakhs)} lakh (${(amountLakhs / 100).toFixed(1)} crore) loan with ${group.lender}, repayment (${group.repaid?.sourceId}) is dated ${repDate} — before the registration (${group.registered?.sourceId}) on ${regDate}.`,
        affectedYears: [
          ...(repDate ? [getFinancialYearForDate(repDate)] : []),
          ...(regDate ? [getFinancialYearForDate(regDate)] : []),
        ],
        affectedRecords: [
          ...(group.registered ? [group.registered.sourceId] : []),
          ...(group.repaid ? [group.repaid.sourceId] : []),
        ],
        whyItMatters: 'An inverted timeline means the filing record alone cannot confirm whether the debt has been settled or remains open.',
        actionTaken: 'Marked both loan filings uncertain and kept wording neutral — stating neither "repaid" nor "outstanding".',
        disposition: 'uncertain',
      });
    } else if (regDate && !repDate) {
      statusText = 'Registered in dataset; no repayment filing present.';
    } else if (regDate && repDate) {
      statusText = `Registered ${regDate}; repayment dated ${repDate}.`;
    }

    loanRecords.push({
      lender: group.lender,
      amountInr: group.amountInr,
      amountLakhs,
      registeredId: group.registered?.sourceId ?? null,
      registeredDate: regDate,
      repaidId: group.repaid?.sourceId ?? null,
      repaidDate: repDate,
      hasDateOrderConflict: hasConflict,
      statusText,
    });
  }

  // Pass 8: Build yearly series & calculate safe YoY growth.
  const yearlySeries: YearlyFinancialRecord[] = [];
  let prevYearStatus: YearStatus | null = null;
  let prevRevenue: number | null = null;
  let prevProfit: number | null = null;
  let prevYearLabel: string | null = null;

  for (const fy of allYears) {
    const selected = selectedAccountByYear.get(fy);
    const supersededIds = (supersededByYear.get(fy) ?? []).map((s) => s.sourceId);
    const annualReturnPresent = annualReturnsByYear.has(fy);

    let status: YearStatus;
    if (!selected) {
      status = 'missing';
    } else if (uncertainYearsSet.has(fy)) {
      status = 'uncertain';
    } else if (partYearSet.has(fy)) {
      status = 'part_year';
    } else {
      status = 'normal';
    }

    const revLakhs = selected?.revenueLakhs ?? null;
    const profLakhs = selected?.profitLakhs ?? null;
    const plotInChart = status === 'normal' || status === 'part_year';

    if (selected && plotInChart) {
      const r = mutableRows[selected.rowIndex];
      if (r) {
        mutableRows[selected.rowIndex] = { ...r, isIncludedInSeries: true };
      }
    }

    const revenueYoY = calculateRevenueYoY(
      status,
      revLakhs,
      prevYearStatus,
      prevRevenue,
      prevYearLabel,
    );
    const profitYoY = calculateProfitYoY(
      status,
      profLakhs,
      prevYearStatus,
      prevProfit,
      prevYearLabel,
    );

    const notes: string[] = [];
    if (status === 'part_year') {
      notes.push('Part year following incorporation.');
    }
    if (status === 'missing') {
      notes.push('No Accounts filing in dataset.');
    }
    if (status === 'uncertain') {
      notes.push('Flagged uncertain; excluded from chart and growth.');
    }
    if (lateTimingYears.has(fy) && modalFilingMonth !== null) {
      notes.push(`Filed later than the usual ${formatMonthName(modalFilingMonth)} pattern.`);
    }
    if (supersededIds.length > 0 && selected) {
      notes.push(`Using revised ${selected.sourceId} (supersedes ${supersededIds.join(', ')}).`);
    }
    if (!annualReturnPresent) {
      notes.push('Annual return absent from dataset.');
    }

    // Unified unusual-change rule across consecutive comparable full years (status === 'normal'
    // for both current and prior year; part-year transitions carry their own not-like-for-like
    // warning instead of being flagged as unusual full-year swings):
    //   1. Revenue YoY: |change| > UNUSUAL_GROWTH_THRESHOLD_PERCENT (100%).
    //   2. Profit YoY:  |change| > UNUSUAL_GROWTH_THRESHOLD_PERCENT (100%), OR a sign transition
    //                   between profit and loss (described in absolute terms, never as a %).
    // Unusual changes are flagged as informational context — never as data errors or causes.
    if (status === 'normal' && prevYearStatus === 'normal' && selected && prevYearLabel) {
      if (
        revenueYoY.kind === 'percentage' &&
        revenueYoY.percent !== null &&
        Math.abs(revenueYoY.percent) > UNUSUAL_GROWTH_THRESHOLD_PERCENT
      ) {
        pushIssue({
          rule: 'unusual_change',
          severity: 'info',
          title: `Large year-on-year revenue change in FY${fy} (${revenueYoY.formatted})`,
          whatHappened: `FY${fy} revenue changed by ${revenueYoY.formatted} compared with FY${prevYearLabel} (from ₹${formatLakhs(prevRevenue ?? 0)} lakh to ₹${formatLakhs(revLakhs ?? 0)} lakh), exceeding the ${UNUSUAL_GROWTH_THRESHOLD_PERCENT}% screening threshold.`,
          affectedYears: [prevYearLabel, fy],
          affectedRecords: [selected.sourceId],
          whyItMatters: 'Rapid year-on-year swings warrant context and a quick check against revised filings and unit labels.',
          actionTaken: 'Retained the value as normal; no magnitude/unit anomaly detected against adjacent periods.',
          disposition: 'retained',
        });
      }

      if (
        profitYoY.kind === 'percentage' &&
        profitYoY.percent !== null &&
        Math.abs(profitYoY.percent) > UNUSUAL_GROWTH_THRESHOLD_PERCENT
      ) {
        pushIssue({
          rule: 'unusual_change',
          severity: 'info',
          title: `Large year-on-year profit change in FY${fy} (${profitYoY.formatted})`,
          whatHappened: `FY${fy} profit changed by ${profitYoY.formatted} compared with FY${prevYearLabel} (from ₹${formatLakhs(prevProfit ?? 0)} lakh to ₹${formatLakhs(profLakhs ?? 0)} lakh), exceeding the ${UNUSUAL_GROWTH_THRESHOLD_PERCENT}% screening threshold.`,
          affectedYears: [prevYearLabel, fy],
          affectedRecords: [selected.sourceId],
          whyItMatters: 'Large profit swings between comparable full years are notable business outcomes worth highlighting alongside revenue changes.',
          actionTaken: 'Retained as a reported result (not a data error); no causal claim made.',
          disposition: 'retained',
        });
      } else if (profitYoY.kind === 'sign_transition') {
        pushIssue({
          rule: 'unusual_change',
          severity: 'info',
          title: `Profit-to-loss or loss-to-profit transition in FY${fy}`,
          whatHappened: `FY${fy} profit ${profitYoY.formatted.charAt(0).toLowerCase()}${profitYoY.formatted.slice(1)} compared with FY${prevYearLabel}.`,
          affectedYears: [prevYearLabel, fy],
          affectedRecords: [selected.sourceId],
          whyItMatters: 'Crossing between profit and loss is a significant financial swing; percentage growth is omitted because the sign changed.',
          actionTaken: 'Retained as a reported result (not a data error) and described in absolute ₹ lakh terms without causal claims.',
          disposition: 'retained',
        });
      }
    }

    yearlySeries.push({
      financialYear: fy,
      status,
      sourceId: selected?.sourceId ?? null,
      filedDate: selected?.normalisedDate ?? null,
      originalUnit: selected?.raw.form === 'Accounts' ? selected.raw.unit : null,
      originalRevenue: selected?.originalRevenue ?? null,
      originalProfit: selected?.originalProfit ?? null,
      revenueLakhs: revLakhs,
      profitLakhs: profLakhs,
      plotInChart,
      isLateTimingNote: lateTimingYears.has(fy),
      hasRevisedSelection: supersededIds.length > 0,
      supersededSourceIds: supersededIds,
      annualReturnPresent,
      revenueYoY,
      profitYoY,
      notes,
    });

    prevYearStatus = status;
    prevRevenue = revLakhs;
    prevProfit = profLakhs;
    prevYearLabel = fy;
  }

  // Pass 9: Build chronological corporate timeline (non-Accounts events).
  const timelineEvents: TimelineEvent[] = [];
  for (const row of mutableRows) {
    if (row.isDuplicate) continue;
    const raw = row.raw;
    const fy = getFinancialYearForDate(row.normalisedDate);

    switch (raw.form) {
      case 'Incorporation':
        timelineEvents.push({
          id: `TL-${row.sourceId}`,
          sourceId: row.sourceId,
          date: row.normalisedDate,
          originalDate: row.originalDate,
          financialYear: fy,
          category: 'incorporation',
          title: 'Company incorporated',
          detail: `Directors: ${raw.directors.join(', ')}. Initial capital: ₹${formatLakhs(inrToLakhs(raw.capital_inr))} lakh (₹${formatInr(raw.capital_inr)}).`,
          uncertain: false,
          badge: `FY${fy} part year starts`,
        });
        break;
      case 'Share allotment':
        timelineEvents.push({
          id: `TL-${row.sourceId}`,
          sourceId: row.sourceId,
          date: row.normalisedDate,
          originalDate: row.originalDate,
          financialYear: fy,
          category: 'capital',
          title: 'Share allotment',
          detail: `${raw.shares.toLocaleString('en-IN')} shares allotted, raising ₹${formatLakhs(inrToLakhs(raw.raised_inr))} lakh (₹${formatInr(raw.raised_inr)}).`,
          uncertain: false,
          badge: null,
        });
        break;
      case 'Loan registered':
        timelineEvents.push({
          id: `TL-${row.sourceId}`,
          sourceId: row.sourceId,
          date: row.normalisedDate,
          originalDate: row.originalDate,
          financialYear: fy,
          category: 'loan',
          title: 'Loan registered',
          detail: `${raw.lender}: ₹${formatLakhs(inrToLakhs(raw.amount_inr))} lakh (₹${(raw.amount_inr / 10_000_000).toFixed(1)} crore).`,
          uncertain: conflictingLoanIds.has(row.sourceId),
          badge: conflictingLoanIds.has(row.sourceId) ? 'Date conflict' : null,
        });
        break;
      case 'Loan repaid':
        timelineEvents.push({
          id: `TL-${row.sourceId}`,
          sourceId: row.sourceId,
          date: row.normalisedDate,
          originalDate: row.originalDate,
          financialYear: fy,
          category: 'loan',
          title: 'Loan repayment recorded',
          detail: `${raw.lender}: ₹${formatLakhs(inrToLakhs(raw.amount_inr))} lakh (₹${(raw.amount_inr / 10_000_000).toFixed(1)} crore).`,
          uncertain: conflictingLoanIds.has(row.sourceId),
          badge: conflictingLoanIds.has(row.sourceId) ? 'Before registration' : null,
        });
        break;
      case 'Director left':
        timelineEvents.push({
          id: `TL-${row.sourceId}`,
          sourceId: row.sourceId,
          date: row.normalisedDate,
          originalDate: row.originalDate,
          financialYear: fy,
          category: 'director',
          title: 'Director left',
          detail: `${raw.name} ceased to be a director.`,
          uncertain: false,
          badge: null,
        });
        break;
      case 'Director joined':
        timelineEvents.push({
          id: `TL-${row.sourceId}`,
          sourceId: row.sourceId,
          date: row.normalisedDate,
          originalDate: row.originalDate,
          financialYear: fy,
          category: 'director',
          title: 'Director joined',
          detail: `${raw.name} was appointed as a director.`,
          uncertain: false,
          badge: null,
        });
        break;
      case 'Annual return':
        timelineEvents.push({
          id: `TL-${row.sourceId}`,
          sourceId: row.sourceId,
          date: row.normalisedDate,
          originalDate: row.originalDate,
          financialYear: raw.financial_year,
          category: 'return',
          title: `Annual return (FY${raw.financial_year})`,
          detail: `${raw.shareholders} shareholders reported in this filing.`,
          uncertain: false,
          badge: null,
        });
        break;
      case 'Accounts':
        break;
    }
  }

  timelineEvents.sort((a, b) => a.date.localeCompare(b.date) || a.sourceId.localeCompare(b.sourceId));

  const financialYearSpan =
    allYears.length > 0 ? `FY${allYears[0]} to FY${allYears[allYears.length - 1]}` : 'N/A';

  return {
    company: rawDoc.company,
    demonstrationNote: rawDoc.note,
    financialYearSpan,
    incorporationDate: incorporation?.normalisedDate ?? null,
    rawCount: rawDoc.filings.length,
    uniqueFilingCount: rawDoc.filings.length - duplicateRowIndices.size,
    duplicateCount: duplicateRowIndices.size,
    normalRecords: mutableRows,
    yearlySeries,
    timelineEvents,
    issues,
    loanRecords,
    missingAccountYears,
    absentAnnualReturnYears,
    uncertainYears: [...uncertainYearsSet],
    modalFilingMonth,
    outlierThresholdFactor: OUTLIER_THRESHOLD_FACTOR,
    outlierHeuristicRationale: OUTLIER_HEURISTIC_RATIONALE,
  };
}
