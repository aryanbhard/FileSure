import { describe, expect, it } from 'vitest';
import rawJson from '../data/filings.json';
import { processFilings } from '../pipeline/process';
import { validateFilingsDocument } from '../pipeline/validate';

function getSeries() {
  const validated = validateFilingsDocument(rawJson);
  if (!validated.ok) {
    throw new Error('Invalid fixture');
  }
  return processFilings(validated.data).yearlySeries;
}

describe('financial calculation rules', () => {
  it('computes FY2017-18 revenue growth +423.9% with a part-year warning', () => {
    const fy17 = getSeries().find((y) => y.financialYear === '2017-18');
    expect(fy17?.revenueYoY.kind).toBe('percentage');
    expect(fy17?.revenueYoY.formatted).toBe('+423.9%');
    expect(fy17?.revenueYoY.warning).toContain('Not like for like');
    expect(fy17?.profitYoY.kind).toBe('sign_transition');
    expect(fy17?.profitYoY.percent).toBeNull();
  });

  it('computes FY2018-19 revenue +122.7% and profit +343.9%', () => {
    const fy18 = getSeries().find((y) => y.financialYear === '2018-19');
    expect(fy18?.revenueYoY.formatted).toBe('+122.7%');
    expect(fy18?.profitYoY.formatted).toBe('+343.9%');
  });

  it('computes FY2019-20 revenue -7.6% and describes profit-to-loss without percentage', () => {
    const fy19 = getSeries().find((y) => y.financialYear === '2019-20');
    expect(fy19?.revenueYoY.formatted).toBe('-7.6%');
    expect(fy19?.profitYoY.kind).toBe('sign_transition');
    expect(fy19?.profitYoY.percent).toBeNull();
    expect(fy19?.profitYoY.formatted).toBe('Moved from profit of ₹18.2 lakh to loss of ₹22.6 lakh');
  });

  it('omits FY2021-22 YoY growth because FY2020-21 is missing', () => {
    const fy21 = getSeries().find((y) => y.financialYear === '2021-22');
    expect(fy21?.revenueYoY.kind).toBe('unavailable');
    expect(fy21?.profitYoY.kind).toBe('unavailable');
  });

  it('computes FY2022-23 revenue +54.5% and profit +81.2%', () => {
    const fy22 = getSeries().find((y) => y.financialYear === '2022-23');
    expect(fy22?.revenueYoY.formatted).toBe('+54.5%');
    expect(fy22?.profitYoY.formatted).toBe('+81.2%');
  });

  it('omits FY2023-24 and FY2024-25 YoY growth because FY2023-24 is uncertain', () => {
    const series = getSeries();
    const fy23 = series.find((y) => y.financialYear === '2023-24');
    const fy24 = series.find((y) => y.financialYear === '2024-25');
    expect(fy23?.revenueYoY.kind).toBe('unavailable');
    expect(fy23?.profitYoY.kind).toBe('unavailable');
    expect(fy24?.revenueYoY.kind).toBe('unavailable');
    expect(fy24?.profitYoY.kind).toBe('unavailable');
  });

  it('says missing rather than zero or negative when prior revenue is null', async () => {
    const { calculateRevenueYoY } = await import('../pipeline/metrics');
    const res = calculateRevenueYoY('normal', 180, 'normal', null, '2021-22');
    expect(res.kind).toBe('unavailable');
    expect(res.reason).toBe('Prior year (FY2021-22) revenue is missing.');
    expect(res.reason).not.toContain('zero');
  });
});
