// 5.95 (owner 2026-12-09, after QA answer bench x03): "Compare Dallas and Phoenix for a 50 MW AI campus: data center
// supply, grid headroom and power prices" read the TX retail rate only, so the answer had no Arizona price. A price ask
// that names markets in two or more US states reads each state's rate, the run gets one more step for it, and the lead
// can say both prices.
import { describe, it, expect, beforeAll } from 'vitest';
import { buildCrossDomainAnswer, energyPriceStepsForMarkets, HEADLINE_MAX } from '../lib/cross-domain-answer.mjs';

const X03 = 'Compare Dallas and Phoenix for a 50 MW AI campus: data center supply, grid headroom and power prices.';
const DAL = { slug: 'dallas', name: 'Dallas', state: 'TX' };
const PHX = { slug: 'phoenix', name: 'Phoenix', state: 'AZ' };

describe('energyPriceStepsForMarkets (pure)', () => {
  it('adds the state not yet priced', () => {
    const s = energyPriceStepsForMarkets(X03, [DAL, PHX], [{ tool: 'get_energy_prices', args_hint: { state: 'TX' } }]);
    expect(s.map((x) => x.args_hint.state)).toEqual(['AZ']);
    expect(s[0].price_fan).toBe(true);
  });
  it('both states when none is priced yet', () => {
    expect(energyPriceStepsForMarkets(X03, [DAL, PHX], []).map((x) => x.args_hint.state)).toEqual(['TX', 'AZ']);
  });
  it('nothing without a price ask, or with one state', () => {
    expect(energyPriceStepsForMarkets('Compare Dallas and Phoenix for a 50 MW AI campus', [DAL, PHX], [])).toEqual([]);
    expect(energyPriceStepsForMarkets(X03, [DAL, { slug: 'houston', name: 'Houston', state: 'TX' }], [])).toEqual([]);
  });
});

describe('the x03 plan reads the AZ rate', () => {
  let P;
  beforeAll(async () => { P = await import('../server.mjs'); }, 120_000);
  it('a get_energy_prices step for TX and one for AZ', () => {
    const p = P._planQuery(X03, {});
    const st = (p.recommended_sequence || []).filter((x) => x.tool === 'get_energy_prices').map((x) => (x.args_hint || {}).state);
    expect(st).toContain('TX');
    expect(st).toContain('AZ');
  });
  it('a one-market price ask is unchanged (one state)', () => {
    const p = P._planQuery('What do power prices and grid headroom look like for a data center in Phoenix?', {});
    const st = (p.recommended_sequence || []).filter((x) => x.tool === 'get_energy_prices').map((x) => (x.args_hint || {}).state);
    expect(st.length).toBeLessThanOrEqual(1);
    expect((p.recommended_sequence || []).some((x) => x.price_fan)).toBe(false);
  });
});

describe('the lead says both prices', () => {
  const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
  const intel = (id, name, n, v) => ({ success: true, market: { id, name }, as_of: '2026-12-09T12:00:00Z',
    stats: { facility_count: n }, siting: { mw: { verified: v } } });
  const rate = (st, v) => ({ ok: true, tool: 'get_energy_prices', filter: { state: st }, as_of: '2026-09-30',
    taste: { headline: { name: 'retail_rate_cents_kwh', value: v, unit: 'cents/kWh', sector: 'all-sector average', window: '2026', as_of: '2026-09-30' } } });
  const steps = [
    ex(3, 'get_market_intel', { market: 'dallas' }, intel('dallas', 'Dallas', 344, { operational_mw: 1166, under_construction_mw: 1375, planned_mw: 1095 })),
    ex(4, 'get_market_intel', { market: 'phoenix' }, intel('phoenix', 'Phoenix', 239, { operational_mw: 1397, under_construction_mw: 814 })),
    ex(5, 'get_grid_intelligence', { iso: 'ERCOT' }, { ok: true, iso: 'ERCOT', as_of: '2026-12-09T07:00:00Z', taste: { headline: { name: 'demand_mw', value: 49988, unit: 'MW', as_of: '2026-12-09T07:00:00Z' } } }),
    ex(6, 'get_energy_prices', { state: 'TX' }, rate('TX', 7.71)),
    ex(7, 'get_energy_prices', { state: 'AZ' }, rate('AZ', 9.12)),
  ];
  const a = buildCrossDomainAnswer({ intent: X03, intent_class: 'market_comparison', place: { label: 'TX', state: 'TX' } },
    steps, new Map(steps.map((e) => [e, e.result])));
  it('TX and AZ rates are both in the lead, within the headline budget', () => {
    // 5.96: two states on one basis share one line (test/comparison-price-full-payload-1209).
    // Grok #764 item 1: the line names its basis (the keyless headline is the all-sector average).
    expect(a.headline).toMatch(/all-sector retail TX 7\.71, AZ 9\.12 cents\/kWh \(EIA, as of 2026-09-30\)/);
    expect(a.headline.length).toBeLessThanOrEqual(HEADLINE_MAX);
  });
  it('the lead is labelled with the markets compared, not the first market\'s state (Grok #764 item 2)', () => {
    expect(a.headline.startsWith('Dallas vs Phoenix.')).toBe(true);
  });
  it('both rates are facts', () => {
    const t = a.facts.map((f) => f.text).join(' ');
    expect(t).toContain('7.71');
    expect(t).toContain('9.12');
  });
});
