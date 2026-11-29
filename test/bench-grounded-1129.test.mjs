// bench-grounded-1129.test.mjs — QA answer bench 2026-11-29 (planner 5.65), check `grounded`: a figure the
// execute_plan lead states must be in some structuredContent.facts[] text (lib/engine-grade.mjs).
//   * the compact budget trims never drop a fact whose figure the lead (block 0) or the fact header SUMMARY quotes
//     (c03 kept 1 of 4 facts beside "PJM ... 12.68 cents/kWh"; x03 lost both DCPI cards behind 43.9 / 43.5);
//   * get_market_intel has a fact: the header's "Tracked 11,313 MW" (x02, x07, x08);
//   * get_grid_intelligence at full depth has a fact: "PJM average time to power 48.3 months" (c03 paid);
//   * the header's queue is the operator's own GW from the timeline step, not the refined row sum (x04 paid 446,266);
//   * a deadline the lead compares against is a dated fact (c05 paid 13 / 23).
import { describe, it, expect } from 'vitest';
import { compactPlanObject, leadFigureSet, figureValues } from '../lib/plan-compact.mjs';
import { factsFromStep, marketIntelFacts, gridIntelFacts } from '../lib/plan-step-facts.mjs';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';
import { deadlineFact } from '../lib/intent-answers.mjs';

const intel = (name, n, mw, rep, asOf = '2026-09-30') => ({
  as_of: asOf, market: { id: name.toLowerCase(), name },
  stats: { facility_count: n, total_power_mw: mw, mw_reporting_count: rep },
});

describe('marketIntelFacts (get_market_intel)', () => {
  it('says facilities and tracked MW with the market and its date', () => {
    const f = marketIntelFacts(intel('Columbus', 112, 2111, 12, '2026-10-13'), { market: 'columbus' });
    expect(f).toHaveLength(1);
    expect(f[0].text).toBe('Columbus: 112 facilities tracked, 2,111 MW across the 12 that report capacity (a floor) (DC Hub market data, as of 2026-10-13).');
    expect(f[0].tool).toBe('get_market_intel');
  });
  it('falls back to siting.mw.total_mw (the figure the fact header prints) when stats has no MW', () => {
    const p = { as_of: '2026-11-03', market: { name: 'Ashburn' }, stats: { facility_count: 590 },
      siting: { mw: { total_mw: 11313, rows_reporting: 200 } } };
    const f = factsFromStep('get_market_intel', p, { market: 'northern-virginia' });
    expect(f[0].text).toContain('11,313 MW across the 200 that report capacity');
  });
  it('no count and no MW: no fact', () => {
    expect(marketIntelFacts({ as_of: '2026-11-03', market: { name: 'X' }, stats: {} }, {})).toEqual([]);
  });
});

describe('gridIntelFacts (get_grid_intelligence)', () => {
  it('a full-depth read says its headroom figures', () => {
    const f = gridIntelFacts({ iso: 'PJM', as_of: '2026-11-29T00:00:00Z', avg_time_to_power_months: 48.3, build_rate_pct: 0 }, { iso: 'PJM' });
    expect(f[0].text).toBe('PJM grid headroom: average time to power 48.3 months, 0% of its scored markets rated BUILD (DC Hub grid intelligence, as of 2026-11-29).');
  });
  it('factsFromStep reads it for get_grid_intelligence (the step the planner runs)', () => {
    const f = factsFromStep('get_grid_intelligence', { iso: 'PJM', as_of: '2026-11-29T00:00:00Z', avg_time_to_power_months: 48.3 }, { iso: 'PJM' });
    expect(f[0].text).toMatch(/^PJM grid headroom: average time to power 48\.3 months/);
  });
  it('a preview (no headroom figure) keeps the taste line through factsFromStep', () => {
    const p = { iso: 'PJM', as_of: '2026-11-28', taste: { headline: { name: 'demand_mw', value: 94230, unit: 'MW', as_of: '2026-11-28' } } };
    expect(gridIntelFacts(p, { iso: 'PJM' })).toEqual([]);
    expect(factsFromStep('get_grid_intelligence', p, { iso: 'PJM' })[0].text).toMatch(/94,230 MW/);
  });
});

describe('compactPlanObject keeps the facts the lead quotes', () => {
  // Five market briefs; the lead quotes the LAST one. A long answer_guide puts the plan over the compact budget,
  // so the 5.62 trim pops facts from the end down to one.
  const markets = [['Alpha', 11, 1001], ['Bravo', 22, 2002], ['Charlie', 33, 3003], ['Delta', 44, 4004], ['Echo', 55, 5005]];
  const plan = () => ({
    _entity: 'plan_execution', ok: true, intent: 'x', intent_class: 'market_outlook',
    answer_guide: 'G'.repeat(12000),
    fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-09-30\nSUMMARY: Tracked 4,004 MW',
    executed: markets.map(([n, c, mw], i) => ({ step: i + 1, tool: 'get_market_intel', status: 'executed', args: { market: n.toLowerCase() },
      result: intel(n, c, mw, 3) })),
  });
  it('without a lead, the budget trim leaves one fact (the pre-existing behaviour)', () => {
    const c = compactPlanObject({ ...plan(), fact_header: undefined });
    expect(c.facts).toHaveLength(1);
  });
  it('the lead figure (block 0) and the SUMMARY figure both survive the trim', () => {
    const c = compactPlanObject(plan(), { lead: 'Echo: 55 facilities tracked, 5,005 MW (DC Hub, as of 2026-09-30).' });
    const texts = c.facts.map((f) => f.text);
    expect(texts.some((t) => t.includes('5,005 MW'))).toBe(true);   // block 0
    expect(texts.some((t) => t.includes('4,004 MW'))).toBe(true);   // fact header SUMMARY
    expect(texts.some((t) => t.includes('2,002 MW'))).toBe(false);  // not quoted: trimmed as before
  });
  it('a quoted fact past the PLAN_FACTS_MAX cap is kept (no budget trim needed)', () => {
    const many = Array.from({ length: 14 }, (_, i) => [`M${i}`, 10 + i, 1000 + i * 111]);
    const p = { _entity: 'plan_execution', ok: true, intent: 'x', intent_class: 'market_outlook',
      executed: many.map(([n, c, mw], i) => ({ step: i + 1, tool: 'get_market_intel', status: 'executed', args: { market: n }, result: intel(n, c, mw, 3) })) };
    const last = `${(1000 + 13 * 111).toLocaleString('en-US')} MW`;
    expect(compactPlanObject(p).facts.some((f) => f.text.includes(last))).toBe(false);
    expect(compactPlanObject(p, { lead: `M13 tracks ${last}.` }).facts.some((f) => f.text.includes(last))).toBe(true);
  });
  it('a number copied from the question pins nothing, and pinned extras are bounded', () => {
    const many = Array.from({ length: 40 }, (_, i) => [`N${i}`, 50, 2000 + i]);
    const p = { _entity: 'plan_execution', ok: true, intent: 'Where can I put a 50 MW campus?', intent_class: 'market_outlook',
      executed: many.map(([n, c, mw], i) => ({ step: i + 1, tool: 'get_market_intel', status: 'executed', args: { market: n }, result: intel(n, c, mw, 3) })) };
    expect(leadFigureSet('50 MW: 50 facilities tracked.', null, p.intent).size).toBe(0);
    expect(compactPlanObject(p, { lead: 'Each market tracks 50 facilities for your 50 MW.' }).facts.length).toBeLessThanOrEqual(10);
    const q = { ...p, intent: 'Where?' };   // 50 is now a lead figure every fact carries: at most PINNED_EXTRA_MAX extra
    expect(compactPlanObject(q, { lead: 'Each market tracks 50 facilities.' }).facts.length).toBe(20);
  });
  it('leadFigureSet: dates, years and /100 scales are not figures; small integers are left out', () => {
    const s = leadFigureSet('DCPI 20/100 in 2027, as of 2026-11-28: 3 sites, 12.5 months, 1,687 requests', null);
    expect([...s].sort((a, b) => a - b)).toEqual([12.5, 20, 1687]);
    expect(figureValues('as of 2026-11-28').size).toBe(0);
  });
});

describe('fact header queue: the operator total leads the refined row sum', () => {
  it('ERCOT: timeline iso_reported 461.4 GW, not "Queue rows sum 446,266 MW"', () => {
    const h = buildPlanFactHeader({ _entity: 'plan_execution', intent_class: 'dc_power_place', executed: [
      { step: 1, tool: 'get_refined_queue', status: 'executed', args: { iso: 'ERCOT' }, result: { total_queued_mw: 446266, filters_applied: { min_mw: 0 } } },
      { step: 2, tool: 'get_power_availability_timeline', status: 'executed', args: { state: 'TX' },
        result: { state: 'TX', queue_context: { iso_reported: [{ iso: 'ERCOT', gw: 461.4, requests: 1847, as_of: '2026-10-31', primary: true }] } } },
    ] });
    expect(h).toContain('Generation queue 461.4 GW (get_power_availability_timeline, ERCOT report, as of 2026-10-31)');
    expect(h).not.toContain('446,266');
  });
  it('no timeline: the row sum is still said, as a row sum', () => {
    const h = buildPlanFactHeader({ _entity: 'plan_execution', intent_class: 'dc_power_place', executed: [
      { step: 1, tool: 'get_refined_queue', status: 'executed', args: { iso: 'ERCOT' }, result: { total_queued_mw: 446266 } } ] });
    expect(h).toContain('Queue rows sum 446,266 MW');
  });
});

describe('deadlineFact', () => {
  it('past the deadline: the same ~N months the lead says, dated by the DCPI card', () => {
    const f = deadlineFact('Chicago', 13, 36, { p: { computed_at: '2026-11-28T10:00:00Z' } });
    expect(f.text).toBe('Chicago DCPI time to power 36 months against the 13-month deadline asked: past it by ~23 months (DCPI, as of 2026-11-28).');
    expect(f.tool).toBe('get_market_dcpi_rank');
  });
  it('withheld: the deadline from the question, no invented time to power', () => {
    expect(deadlineFact('Chicago', 13, null, null).text).toBe('Deadline asked: 13 months from this run (read from the question); Chicago DCPI time to power is withheld at this access level.');
  });
});
