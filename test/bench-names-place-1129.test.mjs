// bench-names-place-1129.test.mjs — QA answer bench 2026-11-29, check `names_place` (the lead names each place asked)
// and the x07/x08 "not DCPI-checked" line (the asked place never matched its own DCPI slug).
import { describe, it, expect } from 'vitest';
import { askedMarket, slugMatchesAsked } from '../lib/intent-answers.mjs';
import { marketWithStateName } from '../lib/cross-domain-answer.mjs';
import { coloSignals, coloFacilityPair } from '../lib/colocation-plan.mjs';

describe('the asked market matches its DCPI slug', () => {
  it('x08: "the Atlanta data center market" asks atlanta', () => {
    expect(askedMarket('How does the Atlanta data center market look for a 20 MW deployment?')).toBe('atlanta');
  });
  it('x07: "columbus ohio" matches the slug columbus (a state NAME qualifies like a code)', () => {
    expect(slugMatchesAsked('columbus', 'columbus ohio')).toBe(true);
    expect(slugMatchesAsked('columbus-oh', 'columbus ohio')).toBe(true);
  });
  it('a direction left alone is not a place: northern virginia / west virginia stay whole', () => {
    expect(slugMatchesAsked('northern', 'northern virginia')).toBe(false);
    expect(slugMatchesAsked('west', 'west virginia')).toBe(false);
    expect(slugMatchesAsked('northern-virginia', 'northern virginia')).toBe(true);
  });
  it('a different city in the same state does not match', () => {
    expect(slugMatchesAsked('cincinnati', 'columbus ohio')).toBe(false);
  });
});

describe('marketWithStateName (x06: states spelled out)', () => {
  it.each([
    [{ market: 'Midland–Odessa', state: 'TX' }, 'Midland–Odessa, Texas'],
    [{ market: 'Williston, ND', state: 'ND' }, 'Williston, North Dakota'],
    [{ market: 'Upper Peninsula', state: 'MI' }, 'Upper Peninsula, Michigan'],
    [{ market: 'Kansas City Missouri', state: 'MO' }, 'Kansas City Missouri'],
  ])('%o -> %s', (r, want) => { expect(marketWithStateName(r)).toBe(want); });
});

describe('c04: two operator-named facilities are a facility pair with no colocation word', () => {
  const C04 = 'Compare Equinix DC11 in Ashburn and CyrusOne Sterling for a 1 MW deployment';
  it('the pair is read, and the place is not part of the facility name', () => {
    const s = coloSignals(C04, { mw: 1 });
    expect(s).not.toBeNull();
    expect(s.pair).toEqual({ a: 'Equinix DC11', b: 'CyrusOne Sterling' });
  });
  it('a market pair with no operator is unchanged (not colocation)', () => {
    expect(coloSignals('Compare Dallas and Phoenix for a 50 MW campus', { mw: 50 })).toBeNull();
  });
  it('coloFacilityPair strips " in <Place>" from a side', () => {
    expect(coloFacilityPair('Compare Equinix DC11 in Ashburn vs Digital Realty IAD39')?.a).toBe('Equinix DC11');
  });
});

// Spelled-out states are worth a few characters, never an asked part: when they would push the queue or headroom out
// of the 300-character headline, the finalists keep their code form.
import { buildCrossDomainAnswer, HEADLINE_MAX } from '../lib/cross-domain-answer.mjs';
describe('capacity_grid: state names only when they cost no other part', () => {
  const Q = 'Where can I get 50 MW of colocation capacity, and what do grid headroom and the interconnection queue look like there?';
  const row = (market, state, iso) => ({ market, state, iso, slug: market.toLowerCase(), verdict: 'BUILD' });
  const queue = (iso, gw) => ({ ok: true, iso, as_of: '2026-11-17', taste: { headline: { name: 'queued_generation_gw', value: gw, unit: 'GW', as_of: '2026-10-31' } } });
  const run = (rows) => {
    const isos = [...new Set(rows.map((r) => r.iso))];
    const executed = [{ step: 1, tool: 'site_selection_canvas', args: { capacity_mw: 50 }, status: 'executed', result: { ok: true, shortlist: rows } },
      ...isos.map((iso) => ({ step: 2, tool: 'get_interconnection_queue', args: { iso }, status: 'executed', result: queue(iso, 123.4) }))];
    return buildCrossDomainAnswer({ intent: Q, intent_class: 'capacity_grid', requested_mw: 50 }, executed, new Map(executed.map((e) => [e, e.result])));
  };
  it('short names: states spelled out, queue kept', () => {
    const a = run([row('Abilene', 'TX', 'ERCOT'), row('Fargo', 'ND', 'MISO')]);
    expect(a.headline).toContain('Abilene, Texas (ERCOT)');
    expect(a.headline).toMatch(/ERCOT queue 123\.4 GW/);
  });
  it('long names: the code form keeps the queue the spelled form would push out', () => {
    const long = 'A Very Long Market Name Used To Fill The Budget';
    const a = run([row(`${long} One`, 'NC', 'PJM'), row(`${long} Two`, 'SC', 'SERC'), row(`${long} Three`, 'ND', 'MISO')]);
    expect(a.headline.length).toBeLessThanOrEqual(HEADLINE_MAX);
    expect(a.headline).toMatch(/PJM 123\.4 GW, SERC 123\.4 GW, MISO 123\.4 GW/);
    expect(a.headline).toContain(`${long} One NC (PJM)`);
  });
});

// x03: "Compare Dallas and Phoenix" led "Data centers: 367 facilities ...; 246 facilities ..." with neither market named.
describe('a two-market place answer puts each market\'s figures under its name', () => {
  const intel = (id, name, n, mw) => ({ success: true, market: { id, name }, as_of: '2026-11-03', stats: { facility_count: n, total_power_mw: mw, mw_reporting_count: 50 } });
  const ex = [
    { step: 1, tool: 'get_market_intel', args: { market: 'dallas' }, status: 'executed', result: intel('dallas', 'Dallas', 367, 4012) },
    { step: 1, tool: 'get_market_intel', args: { market: 'phoenix' }, status: 'executed', result: intel('phoenix', 'Phoenix', 246, 3100) },
    { step: 2, tool: 'get_grid_intelligence', args: { iso: 'ERCOT' }, status: 'executed', result: { ok: true, iso: 'ERCOT', as_of: '2026-11-25T00:00:00Z',
      taste: { headline: { name: 'demand_mw', value: 52574, unit: 'MW', as_of: '2026-11-25T00:00:00Z' } } } },
  ];
  it('Dallas and Phoenix each lead their own figures', () => {
    const a = buildCrossDomainAnswer({ intent: 'Compare Dallas and Phoenix for data center capacity and grid headroom', intent_class: 'market_comparison' },
      ex, new Map(ex.map((e) => [e, e.result])));
    // Grok #764 (2026-12-09): the markets share one date, so it is said once at the end of the line.
    expect(a.headline).toContain('Data centers: Dallas 367 facilities, 4,012 MW tracked; Phoenix 246 facilities, 3,100 MW tracked (as of 2026-11-03).');
  });
  it('one market: unchanged (no name prefix)', () => {
    const one = [ex[0], ex[2]];
    const a = buildCrossDomainAnswer({ intent: 'Dallas data center capacity and grid headroom', intent_class: 'market_outlook' }, one, new Map(one.map((e) => [e, e.result])));
    expect(a.headline).toContain('Data centers: 367 facilities, 4,012 MW tracked (as of 2026-11-03).');
  });
});
