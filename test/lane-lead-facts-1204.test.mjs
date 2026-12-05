// An execute_plan lead states only figures facts[] holds.
// Fixtures mirror live keyless reads of 2026-12-05 (planner 5.87), graded by lib/engine-grade.mjs as the daily bench does.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { compactPlanObject, PLAN_COMPACT_BUDGET } from '../lib/plan-compact.mjs';
import { gradeAnswer } from '../lib/engine-grade.mjs';
import { coloSignals } from '../lib/colocation-plan.mjs';
import { factsFromExecuted } from '../lib/plan-step-facts.mjs';

const TODAY = '2026-12-05';
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const row = (name, provider, city, state) => ({ as_of: '2026-03-30', city, name, provider, slug: name.toLowerCase().replace(/ /g, '-'), state });
const rate = (st, v) => ({ filter: {}, as_of: '2026-09-30', taste: { headline: { value: v, unit: 'cents/kWh', window: '2026', sector: 'all-sector average', as_of: '2026-09-30' } } });

// The compact answer as it is served: block 0 clips the headline near 300 characters; the wall's first line repeats it whole.
function served(intent, cls, answer, executed) {
  const clipped = answer.headline.length > 300 ? `${answer.headline.slice(0, 299)}…` : answer.headline;
  const plan = { _entity: 'plan_execution', ok: true, intent, intent_class: cls, intent_answer: answer, answer_guide: 'G'.repeat(PLAN_COMPACT_BUDGET), executed };
  const sc = compactPlanObject(plan, { lead: clipped });
  return { sc, msg: { result: { content: [{ type: 'text', text: `${answer.headline} Source: DC Hub (dchub.cloud).` }], structuredContent: sc } } };
}
function colo(intent, cls, place, kw, executed) {
  const cs = coloSignals(intent, {});
  expect(cs.metro, place).toBeTruthy();
  return buildColocationAnswer({ intent, intent_class: cls, metro: cs.metro, metros: [], kw, today: TODAY }, executed, null);
}
const dcpi = { market_slug: 'ashburn', verdict: 'AVOID', composite_score: 20.2, computed_at: '2026-12-04T10:00:00Z' };

describe('colocation leads: every figure is in facts[] after the size trim', () => {
  it('Northern Virginia price ask: the row age, the rate and the kWh arithmetic', () => {
    const q = 'What does colocation cost in Northern Virginia per kW per month?';
    const exs = [ex(1, 'get_market_dcpi_rank', { market_slug: 'northern-virginia' }, dcpi),
      ex(2, 'search_facilities', { query: 'Northern Virginia', state: 'VA' }, { data: [row('CoreSite VA Campus', 'CoreSite', 'Reston', 'VA')], total_matching: null }),
      ex(3, 'get_energy_prices', { iso: 'PJM' }, rate('PJM', 12.68))];
    const a = colo(q, 'pricing_out_of_scope', 'Northern Virginia', null, exs);
    expect(a.headline).toMatch(/over 90 days ago.*730 kWh.*12\.68 cents\/kWh/);
    const { sc, msg } = served(q, 'pricing_out_of_scope', a, exs);
    expect(sc.facts.some((f) => f.text.includes('12.68 cents/kWh') && f.as_of === '2026-09-30')).toBe(true);
    expect(sc.facts.find((f) => /730 kWh/.test(f.text)).text).toContain('(arithmetic, not a reading)');
    expect(gradeAnswer({ id: 'c03', intent: q, require_figure: false }, msg).checks.grounded).toMatchObject({ status: 'PASS' });
  });
  it('Phoenix 300 kW: the monthly kWh for the size asked', () => {
    const q = 'Colocation in Phoenix for 300 kW, and what is the local power cost?';
    const exs = [ex(1, 'search_facilities', { query: 'Phoenix', state: 'AZ' }, { data: [row('Vantage Phoenix Campus', 'Vantage', 'Goodyear', 'AZ')], total_matching: null, _params_not_applied: ['min_capacity_mw'] }),
      ex(2, 'get_energy_prices', { state: 'AZ' }, rate('AZ', 10.03))];
    const a = colo(q, 'pricing_out_of_scope', 'Phoenix', 300, exs);
    const { msg } = served(q, 'pricing_out_of_scope', a, exs);
    expect(a.headline).toContain('219,000 kWh');
    expect(gradeAnswer({ id: 'c07', intent: q }, msg).checks.grounded).toMatchObject({ status: 'PASS' });
  });
  it('Ashburn 500 kW: the facility rows and their age are a dated fact; no rate line is claimed', () => {
    const q = 'Colocation options in Ashburn for 500 kW';
    const exs = [ex(1, 'get_market_dcpi_rank', { market_slug: 'northern-virginia' }, dcpi),
      ex(2, 'search_facilities', { city: 'Ashburn', state: 'VA' }, { data: [row('Equinix DC21', 'Equinix', 'Ashburn', 'VA')], total_matching: null, _params_not_applied: ['min_capacity_mw'] })];
    const a = colo(q, 'colocation', 'Ashburn', 500, exs);
    expect(a.facts).toEqual([{ tool: 'search_facilities', as_of: '2026-03-30', entity: 'Ashburn',
      text: 'Facilities on record for "Ashburn": Equinix DC21 (facility rows last read 2026-03-30, over 90 days ago) (DC Hub facility records).' }]);
    const { msg } = served(q, 'colocation', a, exs);
    expect(gradeAnswer({ id: 'c01', intent: q }, msg).checks.grounded).toMatchObject({ status: 'PASS' });
  });
});

describe('the size trim reads the whole headline, not only the clipped block 0', () => {
  it('a fact quoted past the clip survives; an unquoted one is still trimmed', () => {
    const exs = ['AZ', 'TX', 'OH'].map((st, i) => ex(i + 1, 'get_energy_prices', { state: st }, rate(st, [10.03, 7.71, 9.99][i])));
    expect(factsFromExecuted(exs)).toHaveLength(3);
    const { sc } = served('What does power cost?', 'price', { headline: `${'x '.repeat(200)}Texas pays 7.71 cents/kWh.` }, exs);
    expect(sc.facts.some((f) => f.text.includes('7.71'))).toBe(true);
    expect(sc.facts.some((f) => f.text.includes('9.99'))).toBe(false);
  });
});
