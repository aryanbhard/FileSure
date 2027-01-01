import { formatLakhs, getFinancialYearForDate } from './rules';
import type { BusinessNarrative, ProcessedFilings } from './types';

function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0).length;
}

function joinList(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

export function generateNarrative(data: ProcessedFilings): BusinessNarrative {
  // Keep every reliable reporting year (do NOT skip years with missing revenue or profit).
  const reliableYears = data.yearlySeries.filter((y) => y.plotInChart);
  const firstYear = reliableYears[0];
  const lastYear = reliableYears[reliableYears.length - 1];

  const lossYears = reliableYears
    .filter((y) => y.profitLakhs !== null && y.profitLakhs < 0)
    .map((y) => (y.status === 'part_year' ? `FY${y.financialYear} (part-year)` : `FY${y.financialYear}`));

  const missingYears = data.missingAccountYears.map((y) => `FY${y}`);
  const missingRevenueYears = reliableYears
    .filter((y) => y.revenueLakhs === null)
    .map((y) => `FY${y.financialYear}`);
  const missingProfitYears = reliableYears
    .filter((y) => y.profitLakhs === null)
    .map((y) => `FY${y.financialYear}`);
  const uncertainYears = data.uncertainYears.map((y) => `FY${y}`);

  const nextAfterUncertain = (() => {
    const firstUncertain = data.uncertainYears[0];
    if (!firstUncertain) return null;
    const idx = data.yearlySeries.findIndex((y) => y.financialYear === firstUncertain);
    return idx >= 0 ? data.yearlySeries[idx + 1] ?? null : null;
  })();

  const startRev = firstYear?.revenueLakhs ?? null;
  const endRev = lastYear?.revenueLakhs ?? null;
  const startLabel = firstYear?.status === 'part_year' ? 'part-year' : 'first reported year';

  const revenueSentence = (() => {
    if (!firstYear || !lastYear) {
      return `${data.company} has no reliable revenue figures in this dataset.`;
    }
    if (firstYear === lastYear) {
      return endRev === null
        ? `${data.company} has missing revenue for FY${lastYear.financialYear}.`
        : `${data.company} reported revenue of ₹${formatLakhs(endRev)} lakh in FY${lastYear.financialYear}. There is no other reliable year to compare it with.`;
    }
    if (startRev === null && endRev === null) {
      return `${data.company} has missing revenue for both FY${firstYear.financialYear} and FY${lastYear.financialYear}.`;
    }
    if (startRev === null) {
      return `${data.company} has missing revenue for FY${firstYear.financialYear}; FY${lastYear.financialYear} reported ₹${formatLakhs(endRev ?? 0)} lakh.`;
    }
    if (endRev === null) {
      return `${data.company} reported ₹${formatLakhs(startRev)} lakh in FY${firstYear.financialYear} (${startLabel}); FY${lastYear.financialYear} revenue is missing.`;
    }
    if (endRev > startRev) {
      return `${data.company} grew reported revenue from ₹${formatLakhs(startRev)} lakh (${startLabel}) to ₹${formatLakhs(endRev)} lakh across ${data.financialYearSpan}.`;
    }
    if (endRev < startRev) {
      return `${data.company} declined in reported revenue from ₹${formatLakhs(startRev)} lakh (${startLabel}) to ₹${formatLakhs(endRev)} lakh across ${data.financialYearSpan}.`;
    }
    return `${data.company} reported unchanged revenue of ₹${formatLakhs(startRev)} lakh (${startLabel}) to ₹${formatLakhs(endRev)} lakh across ${data.financialYearSpan}.`;
  })();

  const latestProfitSentence = (() => {
    if (!lastYear) return '';
    if (lastYear.profitLakhs === null) {
      return `Latest FY${lastYear.financialYear} profit is missing.`;
    }
    const p = lastYear.profitLakhs;
    if (p < 0) return `Latest FY${lastYear.financialYear} loss: ₹${formatLakhs(Math.abs(p))} lakh.`;
    if (p === 0) return `Latest FY${lastYear.financialYear} broke even (₹0 lakh).`;
    return `Latest FY${lastYear.financialYear} profit: ₹${formatLakhs(p)} lakh.`;
  })();

  const hasAnyMissingProfit = missingProfitYears.length > 0;
  const hasAnyZeroProfit = reliableYears.some((y) => y.profitLakhs === 0);
  const hasProfitFigures = reliableYears.some((y) => y.profitLakhs !== null);
  const noProfitText = 'Profitability cannot be assessed: no reliable profit figures are available.';
  const lossSentence = !hasProfitFigures
    ? noProfitText
    : lossYears.length > 0
      ? hasAnyMissingProfit || hasAnyZeroProfit
        ? `Losses occurred in ${joinList(lossYears)}.`
        : `Losses occurred in ${joinList(lossYears)}, with profits in the other reliable filings.`
      : hasAnyMissingProfit
        ? 'No losses were reported among available profit figures.'
        : 'No losses were recorded in the reliable filings.';

  const interruptionParts: string[] = [];
  if (missingYears.length > 0) {
    interruptionParts.push(`${joinList(missingYears)} is missing`);
  }
  if (missingRevenueYears.length > 0) {
    interruptionParts.push(`revenue is missing in ${joinList(missingRevenueYears)}`);
  }
  if (missingProfitYears.length > 0) {
    interruptionParts.push(`profit is missing in ${joinList(missingProfitYears)}`);
  }
  if (uncertainYears.length > 0) {
    interruptionParts.push(`${joinList(uncertainYears)} is flagged doubtful`);
  }
  const interruptionSentence =
    interruptionParts.length > 0
      ? `${joinList(interruptionParts).charAt(0).toUpperCase()}${joinList(interruptionParts).slice(1)} in the dataset.`
      : '';

  const growthGapSentence = nextAfterUncertain
    ? `FY${nextAfterUncertain.financialYear} growth cannot be reliably calculated because the prior year (${joinList(uncertainYears)}) is doubtful.`
    : '';

  const hasLoanConflict = data.loanRecords.some((l) => l.hasDateOrderConflict);
  const disclaimerSentence = hasLoanConflict
    ? 'These are fictional demonstration filings; corporate events and loan contradictions are noted without asserting causes.'
    : 'These are fictional demonstration filings; corporate events are noted without asserting causes.';

  // Concise deterministic template — dynamically derived from processed data, <= 120 words.
  const oneMinuteSummary = [
    revenueSentence,
    latestProfitSentence,
    lossSentence,
    interruptionSentence,
    growthGapSentence,
    disclaimerSentence,
  ]
    .filter(Boolean)
    .join(' ');

  const shareEvent = data.normalRecords.find((r) => !r.isDuplicate && r.raw.form === 'Share allotment');
  const dirLeft = data.normalRecords.find((r) => !r.isDuplicate && r.raw.form === 'Director left');
  const dirJoined = data.normalRecords.find((r) => !r.isDuplicate && r.raw.form === 'Director joined');
  const loanConflict = data.loanRecords.find((l) => l.hasDateOrderConflict);

  // Derive notable profitability highlights dynamically without repeating sentences.
  const profitHighlights: string[] = [];
  const pushUnique = (sentence: string): void => {
    const trimmed = sentence.trim();
    if (trimmed && !profitHighlights.includes(trimmed)) {
      profitHighlights.push(trimmed);
    }
  };

  if (lossYears.length > 0) {
    pushUnique(`Reported losses occurred in ${joinList(lossYears)}.`);
  }
  if (firstYear && firstYear.profitLakhs === null) {
    pushUnique(`FY${firstYear.financialYear} profit is missing.`);
  }
  const peakGrowthYear = reliableYears.find(
    (y) =>
      y.status === 'normal' &&
      y.revenueYoY.kind === 'percentage' &&
      y.revenueYoY.percent !== null &&
      y.revenueYoY.percent > 100,
  );
  if (peakGrowthYear) {
    pushUnique(
      `In FY${peakGrowthYear.financialYear}, revenue changed ${peakGrowthYear.revenueYoY.formatted} and profit ${
        peakGrowthYear.profitYoY.kind === 'percentage'
          ? `changed ${peakGrowthYear.profitYoY.formatted}`
          : peakGrowthYear.profitYoY.formatted.toLowerCase()
      }.${peakGrowthYear.revenueYoY.warning ? ` ${peakGrowthYear.revenueYoY.warning}` : ''}`,
    );
  }
  const transitionYear = reliableYears.find(
    (y) => y.status === 'normal' && y.profitYoY.kind === 'sign_transition',
  );
  if (transitionYear && transitionYear.financialYear !== peakGrowthYear?.financialYear) {
    pushUnique(
      `In FY${transitionYear.financialYear}, revenue changed ${transitionYear.revenueYoY.formatted} and profit ${transitionYear.profitYoY.formatted.toLowerCase()}.${transitionYear.revenueYoY.warning ? ` ${transitionYear.revenueYoY.warning}` : ''}`,
    );
  }
  if (lastYear) {
    if (lastYear.profitLakhs === null) {
      pushUnique(`The latest reliable filing (FY${lastYear.financialYear}) has missing profit.`);
    } else {
      const p = lastYear.profitLakhs;
      const profitResultText =
        p < 0
          ? `₹${formatLakhs(Math.abs(p))} lakh loss`
          : p === 0
            ? '₹0 lakh (break-even)'
            : `₹${formatLakhs(p)} lakh profit`;
      pushUnique(
        `The latest reliable filing (FY${lastYear.financialYear}) reported ${profitResultText}${
          lastYear.revenueYoY.kind === 'unavailable' && lastYear.revenueYoY.reason
            ? ` (YoY omitted: ${lastYear.revenueYoY.reason.charAt(0).toLowerCase()}${lastYear.revenueYoY.reason.slice(1)})`
            : '.'
        }`,
      );
    }
  }

  const shareFy = shareEvent ? getFinancialYearForDate(shareEvent.normalisedDate) : null;
  const dirFy = dirLeft
    ? getFinancialYearForDate(dirLeft.normalisedDate)
    : dirJoined
      ? getFinancialYearForDate(dirJoined.normalisedDate)
      : null;

  const firstYearPhrase =
    firstYear && startRev !== null
      ? `FY${firstYear.financialYear} (₹${formatLakhs(startRev)} lakh${firstYear.status === 'part_year' ? ', part year' : ''})`
      : firstYear
        ? `FY${firstYear.financialYear} (revenue missing)`
        : 'the first reported period';
  const lastYearPhrase =
    lastYear && endRev !== null
      ? `FY${lastYear.financialYear} (₹${formatLakhs(endRev)} lakh)`
      : lastYear
        ? `FY${lastYear.financialYear} (revenue missing)`
        : 'the latest reported period';

  const interpretationPoints: { heading: string; body: string }[] = [
    {
      heading: 'Multi-year revenue scale',
      body: !firstYear
        ? 'No reliable Accounts figures are available, so revenue cannot be compared.'
        : firstYear === lastYear
        ? `Only FY${firstYear.financialYear} has reliable Accounts figures, so there is no change to compare.`
        : `Across the reliable Accounts filings from ${firstYearPhrase} to ${lastYearPhrase}, reported turnover ${
        startRev !== null && endRev !== null
          ? endRev > startRev
            ? 'expanded'
            : endRev < startRev
              ? 'declined'
              : 'remained unchanged'
          : 'cannot be compared directly due to missing revenue'
      }.${
        firstYear?.status === 'part_year'
          ? ` Because FY${firstYear.financialYear} covers less than a full 12 months, growth into the first full year is not a like-for-like comparison.`
          : ''
      }`,
    },
    {
      heading: 'Profitability swings',
      body:
        profitHighlights.length > 0
          ? profitHighlights.join(' ')
          : noProfitText,
    },
    {
      heading: 'Concurrent corporate events (no causal claim)',
      body: [
        shareEvent && shareEvent.raw.form === 'Share allotment' && shareFy
          ? `In the same period as FY${shareFy}, a share allotment of ${shareEvent.raw.shares.toLocaleString('en-IN')} shares raised ₹${formatLakhs(shareEvent.amountLakhs ?? 0)} lakh.`
          : null,
        dirLeft?.raw.form === 'Director left' && dirJoined?.raw.form === 'Director joined' && dirFy
          ? `In the same period as FY${dirFy}${data.missingAccountYears.includes(dirFy) ? ' (which has no Accounts filing)' : ''}, ${dirLeft.raw.name} left and ${dirJoined.raw.name} joined the board.`
          : null,
        loanConflict
          ? `A ₹${formatLakhs(loanConflict.amountLakhs)} lakh loan with ${loanConflict.lender} carries contradictory registration and repayment dates; the dataset cannot confirm whether it is repaid or outstanding.`
          : null,
        'The filings contain no operational explanations or cause-and-effect evidence linking these events to revenue or profit changes.',
      ]
        .filter(Boolean)
        .join(' '),
    },
    {
      heading: 'Data gaps and shareholder visibility',
      body: [
        data.absentAnnualReturnYears.length > 0
          ? `Annual returns are absent from this supplied dataset for ${data.absentAnnualReturnYears.map((y) => `FY${y}`).join(', ')}, limiting annual shareholder visibility. That absence reflects only what is included here, not whether returns were filed externally.`
          : 'Annual returns are present across the entire financial-year span in this dataset.',
        uncertainYears.length > 0
          ? `The doubtful ${joinList(uncertainYears)} record is excluded from trend lines and YoY calculations until verified.`
          : null,
      ]
        .filter(Boolean)
        .join(' '),
    },
  ];

  return {
    oneMinuteSummary,
    summaryWordCount: countWords(oneMinuteSummary),
    interpretationPoints,
    limitationNote:
      'All commentary is generated deterministically from fixed templates over the processed filings. No external AI, estimates, or causal assumptions are used.',
  };
}
