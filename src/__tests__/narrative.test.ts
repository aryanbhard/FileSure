import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Charts } from '../components/Charts';
import { Overview } from '../components/Overview';
import { Timeline } from '../components/Timeline';
import rawJson from '../data/filings.json';
import { generateNarrative } from '../pipeline/narrative';
import { processFilings } from '../pipeline/process';
import type { RawFilingsDocument } from '../pipeline/types';
import { validateFilingsDocument } from '../pipeline/validate';

describe('deterministic narrative templates', () => {
  it('keeps the one-minute summary at or under 120 words and includes all required facts and both loss years', () => {
    const validated = validateFilingsDocument(rawJson);
    if (!validated.ok) {
      throw new Error('Invalid fixture');
    }
    const processed = processFilings(validated.data);
    const narrative = generateNarrative(processed);

    expect(narrative.summaryWordCount).toBeLessThanOrEqual(120);
    expect(narrative.oneMinuteSummary).toContain('18.4 lakh');
    expect(narrative.oneMinuteSummary).toContain('1,124.6 lakh');
    expect(narrative.oneMinuteSummary).toContain('FY2016-17 (part-year)');
    expect(narrative.oneMinuteSummary).toContain('FY2019-20');
    expect(narrative.oneMinuteSummary).toContain('FY2020-21');
    expect(narrative.oneMinuteSummary).toContain('FY2023-24');
    expect(narrative.oneMinuteSummary).toContain('FY2024-25');
  });

  it('uses non-causal wording for concurrent corporate events', () => {
    const validated = validateFilingsDocument(rawJson);
    if (!validated.ok) {
      throw new Error('Invalid fixture');
    }
    const narrative = generateNarrative(processFilings(validated.data));
    const fullText = [
      narrative.oneMinuteSummary,
      ...narrative.interpretationPoints.map((p) => p.body),
    ].join(' ');

    expect(fullText.toLowerCase()).toContain('in the same period');
    expect(fullText.toLowerCase()).not.toContain('caused');
  });

  it('words declining revenue as declined, unchanged as unchanged, latest-year loss positively, and omits loan contradictions when none exist', () => {
    const lossLastDoc: RawFilingsDocument = {
      note: 'Synthetic decline dataset.',
      company: 'LossLast Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 80, profit: -50 },
      ],
    };
    const nLoss = generateNarrative(processFilings(lossLastDoc));
    expect(nLoss.oneMinuteSummary).toContain('declined in reported revenue');
    expect(nLoss.oneMinuteSummary).not.toContain('grew reported revenue');
    expect(nLoss.oneMinuteSummary).not.toContain('loan contradictions');
    const interp = nLoss.interpretationPoints.map((p) => p.body).join(' ');
    expect(interp).toContain('₹50 lakh loss');
    expect(interp).not.toContain('₹-50 lakh profit');

    const flatDoc: RawFilingsDocument = {
      note: 'Synthetic flat dataset.',
      company: 'Flat Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 100, profit: 10 },
      ],
    };
    const nFlat = generateNarrative(processFilings(flatDoc));
    expect(nFlat.oneMinuteSummary).toContain('unchanged revenue');
  });

  it('derives all text, issues, chart subtitles, and aria-labels dynamically with zero old years remaining', () => {
    const altDoc: RawFilingsDocument = {
      note: 'Alternative synthetic dataset.',
      company: 'Example Works LLP',
      filings: [
        { id: 'I1', form: 'Incorporation', filed: '2028-08-20', financial_year: null, directors: ['A'], capital_inr: 100000 },
        { id: 'A1', form: 'Accounts', filed: '2029-10-20', financial_year: '2028-29', unit: 'lakhs', revenue: 50, profit: -5 },
        { id: 'A2', form: 'Accounts', filed: '2030-10-20', financial_year: '2029-30', unit: 'lakhs', revenue: 200, profit: 20 },
        // FY2030-31 missing
        { id: 'A3', form: 'Accounts', filed: '2032-10-20', financial_year: '2031-32', unit: 'lakhs', revenue: 300, profit: 30 },
        { id: 'A4', form: 'Accounts', filed: '2033-10-20', financial_year: '2032-33', unit: 'lakhs', revenue: 3, profit: 0.2 }, // doubtful
        { id: 'A5', form: 'Accounts', filed: '2034-10-20', financial_year: '2033-34', unit: 'lakhs', revenue: 450, profit: 45 },
        { id: 'A6', form: 'Accounts', filed: '2035-10-20', financial_year: '2034-35', unit: 'lakhs', revenue: 540, profit: 60 },
      ],
    };

    const processed = processFilings(altDoc);
    const narrative = generateNarrative(processed);
    const chartsHtml = renderToStaticMarkup(createElement(Charts, { data: processed }));

    const allGenerated = [
      narrative.oneMinuteSummary,
      ...narrative.interpretationPoints.map((p) => `${p.heading} ${p.body}`),
      ...processed.issues.map((i) => `${i.title} ${i.whatHappened} ${i.whyItMatters} ${i.actionTaken}`),
      chartsHtml,
    ].join(' ');

    for (const oldYear of ['2016-17', '2017-18', '2018-19', '2019-20', '2020-21', '2021-22', '2022-23', '2023-24', '2024-25']) {
      expect(allGenerated).not.toContain(oldYear);
    }

    expect(processed.incorporationDate).toBe('2028-08-20');
    expect(narrative.oneMinuteSummary).toContain('FY2028-29 (part-year)');
    expect(narrative.oneMinuteSummary).toContain('FY2030-31 is missing');
    expect(narrative.oneMinuteSummary).toContain('FY2032-33 is flagged doubtful');
    expect(chartsHtml).toContain('FY2028-29 is a part year');
  });

  it('handles first-year and latest-year missing revenue and profit without skipping or borrowing earlier values', () => {
    const firstMissingRev: RawFilingsDocument = {
      note: 'demo',
      company: 'FirstMissRev Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: null, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 200, profit: 20 },
      ],
    };
    const p1 = processFilings(firstMissingRev);
    const n1 = generateNarrative(p1);
    expect(n1.oneMinuteSummary).toContain('missing revenue for FY2021-22');
    expect(n1.oneMinuteSummary.toLowerCase()).toContain('revenue is missing in fy2021-22');
    const c1 = renderToStaticMarkup(createElement(Charts, { data: p1 }));
    expect(c1).toContain('missing revenue for FY2021-22');
    expect(c1).toContain('Missing revenue (no interpolation)');
    expect(c1).toContain('>Missing<');

    const latestMissingRev: RawFilingsDocument = {
      note: 'demo',
      company: 'LatestMissRev Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: null, profit: 25 },
      ],
    };
    const n2 = generateNarrative(processFilings(latestMissingRev));
    expect(n2.oneMinuteSummary).toContain('FY2022-23 revenue is missing');
    expect(n2.oneMinuteSummary).not.toContain('grew reported revenue');

    const firstMissingProf: RawFilingsDocument = {
      note: 'demo',
      company: 'FirstMissProf Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 100, profit: null },
        { id: 'A2', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 150, profit: 20 },
      ],
    };
    const p3 = processFilings(firstMissingProf);
    const n3 = generateNarrative(p3);
    expect(n3.oneMinuteSummary.toLowerCase()).toContain('profit is missing in fy2021-22');
    expect(n3.interpretationPoints[1]?.body).toContain('FY2021-22 profit is missing');
    const c3 = renderToStaticMarkup(createElement(Charts, { data: p3 }));
    expect(c3).toContain('missing profit in FY2021-22');
    expect(c3).toContain('Missing profit (no interpolation)');

    const latestMissingProf: RawFilingsDocument = {
      note: 'demo',
      company: 'LatestMissProf Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 150, profit: null },
      ],
    };
    const n4 = generateNarrative(processFilings(latestMissingProf));
    expect(n4.oneMinuteSummary.toLowerCase()).toContain('profit is missing in fy2022-23');
    expect(n4.interpretationPoints[1]?.body).toContain('The latest reliable filing (FY2022-23) has missing profit');
    expect(n4.interpretationPoints[1]?.body).not.toContain('reported ₹10 lakh profit');
  });

  it('has no repeated sentences in interpretation and states latest profit/loss without claiming missing years were profitable', () => {
    const validated = validateFilingsDocument(rawJson);
    if (!validated.ok) throw new Error('Invalid fixture');
    const processed = processFilings(validated.data);
    const narrative = generateNarrative(processed);

    // No repeated sentences across interpretation
    const allSentences = narrative.interpretationPoints
      .flatMap((p) => p.body.split(/(?<=[.!?])\s+/))
      .map((s) => s.trim())
      .filter(Boolean);
    expect(new Set(allSentences).size).toBe(allSentences.length);

    // Summary states latest profit and stays <= 120 words
    expect(narrative.summaryWordCount).toBeLessThanOrEqual(120);
    expect(narrative.oneMinuteSummary).toContain('Latest FY2024-25 profit: ₹102.3 lakh');

    // Does not claim other years were profitable if a profit figure is missing
    const withMissingProf: RawFilingsDocument = {
      note: 'demo',
      company: 'GapProf Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: -10 },
        { id: 'A2', form: 'Accounts', filed: '2022-10-20', financial_year: '2021-22', unit: 'lakhs', revenue: 120, profit: null },
        { id: 'A3', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: 150, profit: -5 },
      ],
    };
    const nMiss = generateNarrative(processFilings(withMissingProf));
    expect(nMiss.summaryWordCount).toBeLessThanOrEqual(120);
    expect(nMiss.oneMinuteSummary).toContain('Latest FY2022-23 loss: ₹5 lakh');
    expect(nMiss.oneMinuteSummary).not.toContain('with profits in the other reliable filings');
  });

  it('uses newest accounts year in Overview showing Missing, groups Timeline by FY without causes, and uses >=10px chart labels', () => {
    const doc: RawFilingsDocument = {
      note: 'demo',
      company: 'Cards Co',
      filings: [
        { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 10 },
        { id: 'A2', form: 'Accounts', filed: '2023-10-20', financial_year: '2022-23', unit: 'lakhs', revenue: null, profit: null },
      ],
    };
    const processed = processFilings(doc);
    const overviewHtml = renderToStaticMarkup(createElement(Overview, { data: processed }));
    expect(overviewHtml).toContain('FY2022-23');
    expect(overviewHtml).toContain('<p class="kpi-label">Latest Reported Revenue</p><p class="kpi-value">Missing</p>');
    expect(overviewHtml).toContain('<p class="kpi-label">Latest Reported Profit</p><p class="kpi-value">Missing</p>');

    const validated = validateFilingsDocument(rawJson);
    if (!validated.ok) throw new Error('Invalid fixture');
    const realProcessed = processFilings(validated.data);
    const timelineHtml = renderToStaticMarkup(createElement(Timeline, { data: realProcessed }));
    expect(timelineHtml).toContain('FY2016-17');
    expect(timelineHtml).toContain('FY2020-21');
    expect(timelineHtml).toContain('FY2023-24');
    expect(timelineHtml).toContain('FY2024-25');
    expect(timelineHtml).toContain('without claiming causes');
    expect(timelineHtml.toLowerCase()).not.toContain('caused');

    const chartsHtml = renderToStaticMarkup(createElement(Charts, { data: realProcessed }));
    const sizes = Array.from(chartsHtml.matchAll(/font-size="([0-9.]+)"/g)).map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.every((s) => s >= 10)).toBe(true);
  });

  it('words losses as losses and explains part-year growth and uncalculated changes', () => {
    const validated = validateFilingsDocument(rawJson);
    if (!validated.ok) throw new Error('Invalid fixture');
    const processed = processFilings(validated.data);
    const html = [Overview, Timeline, Charts]
      .map((component) => renderToStaticMarkup(createElement(component, { data: processed })))
      .join('');
    expect(html).toContain('Loss 22.6');
    expect(html).not.toMatch(/₹-\d/);
    expect(html).toContain('not normal annual growth');
    expect(html).toContain('Not calculated: Accounts filing is missing for this year.');
    const interpretation = generateNarrative(processed).interpretationPoints.map((p) => p.body).join(' ');
    expect(interpretation).toContain('not normal annual growth');
  });

  it('makes no profitability claim without profit figures and no change claim without a comparison', () => {
    const run = (filings: RawFilingsDocument['filings']) => {
      const n = generateNarrative(processFilings({ note: 'demo', company: 'Edge Co', filings }));
      return [n.oneMinuteSummary, ...n.interpretationPoints.map((p) => p.body)].join(' ');
    };
    const incorporationOnly = run([
      { id: 'I1', form: 'Incorporation', filed: '2020-08-20', financial_year: null, directors: ['A'], capital_inr: 1 },
    ]);
    expect(incorporationOnly).toContain('Profitability cannot be assessed');
    expect(incorporationOnly).not.toMatch(/Profitability varied|No losses|unchanged|FY2020-21 to FY2020-21/);

    const oneYear = run([
      { id: 'A1', form: 'Accounts', filed: '2021-10-20', financial_year: '2020-21', unit: 'lakhs', revenue: 100, profit: 5 },
    ]);
    expect(oneYear).toContain('there is no change to compare');
    expect(oneYear).not.toMatch(/unchanged|grew|declined|expanded|FY2020-21 to FY2020-21/);
  });
});
