// QA answer bench c07, paid seat, energy_side RED since 2026-12-10 (re-run live 2026-12-12 22:07Z, planner 5.96):
// "Colocation in Phoenix for 300 kW, and what is the local power cost?" ran get_energy_prices for AZ and never said the
// rate. A full read's fact is "0.0789 $/kWh"; the colocation answer looked for "cents/kWh" only. And the rate sat at the
// end of the headline, past the 600 characters block 0 keeps. Shapes below are the live paid ones.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer, powerPriceAsked } from '../lib/colocation-answer.mjs';
import { planLeadText, PLAN_LEAD_MAX } from '../lib/plan-lead-text.mjs';
import { compactPlanObject } from '../lib/plan-compact.mjs';
import { gradeAnswer } from '../lib/engine-grade.mjs';
import { coloSignals } from '../lib/colocation-plan.mjs';

const Q = 'Colocation in Phoenix for 300 kW, and what is the local power cost?';
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const row = (name, operator, status, mw) => ({ name, operator, provider: operator, city: 'Phoenix', state: 'AZ', status, capacity_mw: mw, power_mw: mw, as_of: '2026-12-12', slug: name.toLowerCase().replace(/ /g, '-') });
const paidRate = { success: true, as_of: '2026-09-30', avg_rate_kwh: 0.1003, industrial_rate_kwh: 0.0789, retail_rate_kwh: 0.1003, filter: { iso: null, sector: 'all', state: 'AZ' }, scope: 'state' };
const keylessRate = { filter: { state: 'AZ' }, as_of: '2026-09-30', taste: { headline: { value: 10.03, unit: 'cents/kWh', window: '2026', sector: 'all-sector average', as_of: '2026-09-30' } } };
const run = (rate) => [
  ex(1, 'get_market_dcpi_rank', { market_slug: 'phoenix' }, { market_slug: 'phoenix', market_name: 'Phoenix', verdict: 'CAUTION', composite_score: 44.2, computed_at: '2026-12-12T18:30:00Z' }),
  ex(2, 'search_facilities', { query: 'Phoenix', state: 'AZ', limit: 10, min_capacity_mw: 0.3 }, { data: [row('Aligned Phoenix Campus', 'Aligned', 'Operational', 180),
    row('STACK Phoenix Campus', 'STACK Infrastructure', 'Under Construction', 225), row('Aligned Phoenix Campus Expansion', 'Aligned', 'Under Construction', 300)], total_matching: 9 }),
  ex(3, 'get_energy_prices', { state: 'AZ' }, rate)];
function answer(q, rate) {
  const cs = coloSignals(q, {});
  const executed = run(rate);
  const ia = buildColocationAnswer({ intent: q, intent_class: 'pricing_out_of_scope', metro: cs.metro, metros: [], kw: 300, today: '2026-12-12' }, executed, null);
  const plan = { _entity: 'plan_execution', ok: true, intent: q, intent_class: 'pricing_out_of_scope', intent_answer: ia, executed };
  const lead = planLeadText(plan);
  const sc = compactPlanObject(plan, { lead });
  return { ia, lead, sc, graded: gradeAnswer({ id: 'c07', intent: q, sides: ['dc', 'energy'] }, { result: { content: [{ type: 'text', text: lead }], structuredContent: sc } }) };
}

describe('c07: a keyed colocation answer says the local power price it read', () => {
  it('the served lead states the rate, in cents, inside block 0, and the bench passes it', () => {
    const { lead, graded } = answer(Q, paidRate);
    expect(lead.length).toBeLessThanOrEqual(PLAN_LEAD_MAX);
    expect(lead).toContain('AZ industrial electricity rate: 7.89 cents/kWh (EIA, as of 2026-09-30).');
    expect(graded.checks.energy_side).toMatchObject({ status: 'PASS' });
    expect(graded.checks.dc_side).toMatchObject({ status: 'PASS' });
    expect(graded.checks.grounded).toMatchObject({ status: 'PASS' });
  });
  it('the facility rows still lead, the rate is said once, and facts[] holds the reading once', () => {
    const { ia, sc } = answer(Q, paidRate);
    expect(ia.headline.startsWith('Facilities on record for "Phoenix": Aligned Phoenix Campus')).toBe(true);
    expect(ia.headline.split('7.89 cents/kWh')).toHaveLength(2);
    expect(ia.headline).toContain('so 300 kW is about 219,000 kWh a month.');
    expect(sc.facts.filter((f) => /0\.0789|7\.89/.test(f.text))).toHaveLength(1);
  });
  it('keyless says its own rate in the same place', () => {
    const { lead } = answer(Q, keylessRate);
    expect(lead).toContain('AZ all-sector average retail electricity rate: 10.03 cents/kWh (2026 average, EIA, as of 2026-09-30).');
  });
  it('a colocation price ask that does not name power keeps the rate after the verdict, keyed too', () => {
    const { ia } = answer('What does 300 kW of colocation cost in Phoenix?', paidRate);
    expect(ia.headline.indexOf('7.89 cents/kWh')).toBeGreaterThan(ia.headline.indexOf('CAUTION'));
  });
  it('reads a power-price ask, not a power ask', () => {
    for (const q of [Q, 'electricity rates near Mesa', 'price of power in Phoenix']) expect(powerPriceAsked(q), q).toBe(true);
    for (const q of ['Which Dallas facilities have power available for 5 MW?', 'What does colocation cost in Phoenix?', 'colocation cost per kW']) expect(powerPriceAsked(q), q).toBe(false);
  });
});
