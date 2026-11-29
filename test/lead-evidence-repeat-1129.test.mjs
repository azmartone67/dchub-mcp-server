// lead-evidence-repeat-1129.test.mjs — 2026-11-29, x02 paid (forced answer bench #4, mcp 622a33f7): the cross-domain place
// lead said "Data centers: 590 facilities, 11,313 MW tracked (as of 2026-11-03)" and planLeadText then appended the
// answer's first evidence line, "Ashburn: 590 facilities tracked, 11,313 MW across the 200 that report capacity (a
// floor) …", the same count twice. An evidence line that repeats a figure the headline states is not printed.
import { describe, it, expect } from 'vitest';
import { planLeadText, repeatsFigure } from '../lib/plan-lead-text.mjs';

const X02 = 'For a 100 MW data center in Northern Virginia, what is the power situation in PJM, what does power cost, and how many data centers are already there?';
const HEAD = 'Northern Virginia (PJM). Data centers: 590 facilities, 11,313 MW tracked (as of 2026-11-03); DCPI AVOID (as of 2026-11-29). '
  + 'Power: PJM headroom: average time to power 48.4 months (as of 2026-11-29); VA industrial electricity rate: 0.1005 $/kWh (EIA, as of 2026-09-30).';
const EV_MARKET = 'Ashburn: 590 facilities tracked, 11,313 MW across the 200 that report capacity (a floor) (DC Hub market data, as of 2026-11-03).';
const plan = (headline, evidence) => ({ _entity: 'plan_execution', intent: X02, executed: [],
  fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-09-30\nENTITY: Ashburn (market) | PJM (ISO)\nSUMMARY: DCPI 20/100 | Tracked 11,313 MW',
  intent_answer: { kind: 'cross_domain', headline, evidence } });
const lead = (p) => planLeadText(p, { env: {} });
const count = (s, sub) => s.split(sub).length - 1;

describe('planLeadText does not print the headline\'s fact a second time', () => {
  it('x02 paid: the market count is said once', () => {
    const t = lead(plan(HEAD, [EV_MARKET, 'Ashburn Data Center Power Index (DCPI) verdict: AVOID (as of 2026-11-29).']));
    expect(t.startsWith(HEAD)).toBe(true);
    expect(count(t, '590 facilities')).toBe(1);
    expect(t).not.toContain('across the 200 that report capacity');
  });
  it('an evidence line with only new figures still rides after the headline', () => {
    const t = lead(plan('Dallas: DCPI CAUTION (43.9).', ['Dallas: 367 facilities tracked, 1,268 MW across the 90 that report capacity (DC Hub market data, as of 2026-11-03).']));
    expect(t).toContain('Dallas: DCPI CAUTION (43.9) (as of 2026-09-30). Dallas: 367 facilities tracked');
  });
});

describe('repeatsFigure', () => {
  it('a shared count or MW figure repeats', () => {
    expect(repeatsFigure(EV_MARKET, HEAD, X02)).toBe(true);
    expect(repeatsFigure('PJM retail 12.68 cents/kWh.', 'Rate 12.68 cents/kWh.')).toBe(true);
  });
  it('dates, years, /100 scales, single digits and the question\'s own numbers are not figures', () => {
    expect(repeatsFigure('Verdict AVOID (as of 2026-11-29).', 'DCPI AVOID (as of 2026-11-29).')).toBe(false);
    expect(repeatsFigure('In 2027 the queue doubles.', 'Ready by 2027.')).toBe(false);
    expect(repeatsFigure('DCPI 20/100.', 'Score 41/100.')).toBe(false);
    expect(repeatsFigure('3 carriers.', '3 markets.')).toBe(false);
    expect(repeatsFigure('A 100 MW load in PJM.', 'For 100 MW: Ashburn.', X02)).toBe(false);
  });
  it('no line or no headline: false', () => {
    expect(repeatsFigure('', HEAD)).toBe(false);
    expect(repeatsFigure(EV_MARKET, '')).toBe(false);
  });
});
