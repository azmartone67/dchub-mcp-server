// Grok 2026-12-03 (2:45 PM recheck and the daily energy note), planner 5.77.
import { describe, it, expect } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { buildGasPriceAnswer, buildQueueSliceAnswer, businessDaysOld } from '../lib/energy-answers.mjs';
import { buildCrossDomainAnswer, placePipelineLine } from '../lib/cross-domain-answer.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { priceCoverageAnswer } from '../lib/plan-lead-text.mjs';
import { buildPermittingAnswer } from '../lib/permitting-answer.mjs';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';
import { plainHeadline } from '../lib/headline-words.mjs';
import { barePlacesAsk, marketState } from '../lib/multi-market.mjs';
import { _planQuery, _gasEconomicsFigureLabels } from '../server.mjs';

const ex = (step, tool, args, result, extra = {}) => ({ step, tool, args, status: 'executed', result, ...extra });
const map = (rows) => new Map(rows.map((e) => [e, e.result]));
const route = (q) => { const p = _planQuery(q, {}); return [p.intent_class, p.recommended_sequence.filter((s) => s.tool === 'get_market_dcpi_rank').map((s) => s.args_hint.market_slug)]; };

describe('a question of only place names', () => {
  it('reads each market', () => {
    expect(route('Columbus OH or Dallas TX')).toEqual(['market_outlook', ['columbus', 'dallas']]);
    expect(route('Columbus or Dallas?')).toEqual(['market_outlook', ['columbus', 'dallas']]);
  });
  it('leaves other questions about those places alone', () => {
    for (const q of ['weather in Dallas and Columbus', 'dinner in Dallas', 'Columbus GA']) expect(route(q)[0], q).not.toBe('market_outlook');
    expect(barePlacesAsk('weather in Dallas', ['dallas'])).toBe(false);
    expect(barePlacesAsk('Dallas', [])).toBe(false);
  });
  it('says each market, for "or" and for "compare"', () => {
    const card = (slug, verdict) => ex(1, 'get_market_dcpi_rank', { market_slug: slug }, { market_slug: slug, verdict, composite_score: 20, as_of: '2026-12-03' });
    const run = (c) => { const r = [card('columbus', 'AVOID'), card('dallas', 'CAUTION')]; return buildIntentAnswer({ named_markets: ['columbus', 'dallas'], ...c }, r, map(r)); };
    for (const c of [{ intent: 'Columbus OH or Dallas TX', intent_class: 'market_outlook' },
      { intent: 'Compare Columbus OH and Dallas TX', intent_class: 'market_comparison', comparison_fallback: true }]) {
      expect(run(c).headline).toMatch(/Columbus: DCPI AVOID.*Dallas: DCPI CAUTION/);
    }
    expect(run({ intent: 'Compare Columbus OH and Dallas TX', intent_class: 'market_comparison' })).toBeNull();
  });
});

describe('Henry Hub is dated by EIA\'s own day', () => {
  const run = (p) => { const r = [ex(1, 'get_gas_economics', { market: 'dallas' }, { as_of: '2026-12-03T04:00:49Z', market: 'dallas', ...p })];
    return buildGasPriceAnswer({ intent: 'What is the Henry Hub price?', intent_class: 'gas_price' }, r, map(r)); };
  it('carries the period and cents, never the run date', () => {
    const a = run({ henry_hub_spot_usd_mmbtu: 3.3, henry_hub_period: '2026-11-24' });
    expect(a.headline).toContain('$3.30/MMBtu (EIA daily spot via DC Hub, as of 2026-11-24');
    expect(a.as_of).toBe('2026-11-24');
    const b = run({ henry_hub_spot_usd_mmbtu: 3.3 });
    expect(b.headline).toContain('trading day not stated');
    expect(b.headline).not.toContain('2026-12-03');
  });
  it('counts business days', () => {
    const now = Date.parse('2026-12-04T01:00:00Z');   // Thursday evening 2026-12-03 in Phoenix
    expect(businessDaysOld('2026-12-01', now)).toBe(2);
    expect(businessDaysOld('2026-11-24', now)).toBe(7);
    expect(businessDaysOld('2026-11-30', now)).toBe(3);
  });
  it('labels the figure with it', () => {
    expect(_gasEconomicsFigureLabels({ henry_hub_period: '2026-12-01' }, {}, '2026-12-03').henry_hub_spot_usd_mmbtu).toMatchObject({ period: '2026-12-01', as_of: '2026-12-01' });
  });
});

it('a mapped-rows count says so; a whole count does not', () => {
  const run = (geo) => { const r = [ex(1, 'get_refined_queue', { state: 'VA', min_mw: 100 }, { count_total_matching: 310, filters_applied: { state: 'VA', geocoded_only: geo } })];
    return buildQueueSliceAnswer({ intent_class: 'interconnection_queue' }, r, map(r)).headline; };
  expect(run(true)).toContain('310 active requests of all sizes with a mapped location');
  expect(run(false)).not.toContain('mapped location');
});

it('a German or French day-ahead ask is answered as not covered', () => {
  const s = { name: 'Germany and France', countries: [{ name: 'Germany' }, { name: 'France' }], price_not_covered: true, mixed_with_us: false };
  const a = priceCoverageAnswer(s);
  expect(a.headline).toContain("Germany and France are outside DC Hub's coverage");
  expect(a.not_established).toEqual(['DC Hub does not hold day-ahead prices for Germany or France.']);
  expect(priceCoverageAnswer({ ...s, mixed_with_us: true })).toBeNull();
  expect(priceCoverageAnswer({ ...s, price_not_covered: false })).toBeNull();
  expect(priceCoverageAnswer(null)).toBeNull();
});

it('headlines say tools and fields in words', () => {
  expect(plainHeadline('find_sites: 3 areas (get_permitting_intel, local_sentiment; get_grid_intelligence.avg_time_to_power_months)'))
    .toBe('site search: 3 areas (permitting records, local opposition report; DC Hub grid read)');
  expect(plainHeadline('see https://dchub.cloud/a_b/c_d now')).toBe('see https://dchub.cloud/a_b/c_d now');
});

it('a shortlisted place with no project says its state beside it', () => {
  const p = { data: [{ project: 'Frontier Campus', status: 'construction' }], completion_filter: { dated_before: 0, dated_straddling: 0, undated_kept: 26 }, last_updated: '2026-12-04T01:13:31.573827' };
  const f = placePipelineLine({ tool: 'get_pipeline', step: 4, args: { state: 'TX' }, p, widened: { widened_from: 'midland-tx', to: 'TX' } });
  expect(f.text).toMatch(/: 0 pipeline projects on record in the metro; TX state-level: 26 projects, for example Frontier Campus \(construction\) \(DC Hub pipeline, read 2026-12-03\)\.$/);
  expect(placePipelineLine({ tool: 'get_pipeline', step: 4, args: { market_slug: 'columbus' }, p: { data: [], count: 0 } }).text).toBe('Columbus: 0 pipeline projects on record (DC Hub pipeline).');
});

it('an answer is dated by the figures its headline says, not an old report in evidence', () => {
  const r = [ex(1, 'get_market_intel', { market: 'northern-virginia' }, { market: 'Ashburn', as_of: '2026-12-03', facility_count: 577 }),
    ex(2, 'get_refined_queue', { iso: 'PJM', state: 'VA' }, { count_total_matching: 312, filters_applied: { iso: 'PJM', state: 'VA' }, freshness_by_iso: { PJM: { source_as_of: '2026-12-03' } } }),
    ex(3, 'get_energy_prices', { iso: 'PJM' }, { wholesale_context: { figures: [
      { name: 'Real-time LMP', value: 74.98, unit: '$/MWh', period: '2026', published: '2026-11-12' },
      { name: 'Capacity price', value: 329.17, unit: '$/MW-day', period: '2026/2027', published: '2025-07-22' }] } })];
  const a = buildCrossDomainAnswer({ intent: 'How do wholesale power prices and the PJM queue affect new data center capacity in Northern Virginia?',
    intent_class: 'dc_power_place', place: { label: 'Northern Virginia', state: 'VA', iso: 'PJM' } }, r, map(r));
  expect(a.facts.some((f) => f.as_of === '2025-07-22')).toBe(true);
  expect(a.as_of >= '2026-11-01').toBe(true);
});

it('the nearest carrier is named, or said as withheld', () => {
  const t = (x) => factsFromStep('get_fiber_readiness', { lat: 1, lon: 2, near_net_bucket: 'near-net', nearest_carrier_km: 0.48, ...x }, {})[0].text;
  expect(t({ top_carriers: [{ carrier: 'Zayo', distance_km: 0.48 }] })).toContain('nearest carrier 0.48 km (Zayo)');
  expect(t({ _top_carriers_withheld: true })).toContain('0.48 km, carrier name withheld at this access level (');
});

it('a moratorium count is the number on record, not one page of it', () => {
  const p = { count: 100, page: { total: 386, has_more: true }, records: Array.from({ length: 100 }, (_, i) => ({ jurisdiction: `Place ${i}`, state: 'TX', stage: 'proposed', as_of: '2026-11-01' })) };
  const r = [ex(1, 'get_permitting_intel', { class: 'moratorium' }, p)];
  const a = buildPermittingAnswer({ intent: 'Which counties have data center moratoriums?', intent_class: 'permitting' }, r, map(r));
  expect(a.headline).toMatch(/^386 data-center moratorium records on record \(100 shown\)/);
});

it('the header date is the answer date, with the oldest input beside it', () => {
  const h = buildPlanFactHeader({ _entity: 'plan_execution', intent_answer: { as_of: '2026-11-12', headline: 'x' },
    provenance: { as_of: '2025-07-22', as_of_kind: 'source_as_of' }, executed: [] });
  expect(h).toContain('AS_OF: 2026-11-12 | AS_OF_BASIS: the figures in the answer');
  expect(h).toContain('OLDEST_INPUT_AS_OF: 2025-07-22');
});

it('a market slug gives the state its pipeline read falls back to', () => {
  expect(['midland-tx', 'upper-michigan', 'williston-nd', 'nowhere-zz'].map(marketState)).toEqual(['TX', 'MI', 'ND', null]);
});
