// 5.96 (owner 2026-12-09, after the x03 live check on mcp!126 / 81866d1b): with full access (a key, or linked access)
// get_energy_prices returns the full payload, not the keyless taste.headline, so priceFact had no short form and used the
// whole fact text ("TX industrial electricity rate: 0.0679 $/kWh (EIA, as of 2026-09-30)"). The lead then fit the TX
// rate alone and dropped AZ, which was in facts[]. The full payload now gets the same short form as the keyless one,
// and two or more states priced on one basis share a single lead line.
import { describe, it, expect } from 'vitest';
import { buildCrossDomainAnswer, priceFact, HEADLINE_MAX } from '../lib/cross-domain-answer.mjs';

const X03 = 'Compare Dallas and Phoenix for a 50 MW AI campus: data center supply, grid headroom and power prices.';
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
// The full get_energy_prices payload as served live on 2026-12-09 (AZ verbatim in the fields read; TX the same shape).
const full = (st, ind, com, avg) => ({ _entity: 'energy', success: true, as_of: '2026-09-30', scope: 'state',
  filter: { iso: null, sector: 'all', state: st },
  industrial_rate_kwh: ind / 100, retail_rate_kwh: avg / 100,
  by_sector: { commercial: { avg_cents_kwh: com, latest_period: '2026' }, industrial: { avg_cents_kwh: ind, latest_period: '2026' } },
  retail_rates: { avg_cents_kwh: avg, latest_period: '2026', states_covered: 1 },
  provenance: { as_of: '2026-09-30', averaging_period: '2026', data_through_month: '2026-09' } });
const intel = (id, name, n, v) => ({ success: true, market: { id, name }, as_of: '2026-12-09T12:00:00Z',
  stats: { facility_count: n }, siting: { mw: { verified: v } } });
const grid = { ok: true, iso: 'ERCOT', as_of: '2026-12-09T07:00:00Z', avg_time_to_power_months: 32.3,
  taste: { headline: { name: 'demand_mw', value: 49988, unit: 'MW', as_of: '2026-12-09T07:00:00Z' } } };

function run(priceSteps) {
  const steps = [
    ex(3, 'get_market_intel', { market: 'dallas' }, intel('dallas', 'Dallas', 344, { operational_mw: 1166, under_construction_mw: 1375, planned_mw: 1095 })),
    ex(4, 'get_market_intel', { market: 'phoenix' }, intel('phoenix', 'Phoenix', 239, { operational_mw: 1397, under_construction_mw: 814 })),
    ex(5, 'get_grid_intelligence', { iso: 'ERCOT' }, grid),
    ...priceSteps,
  ];
  return buildCrossDomainAnswer({ intent: X03, intent_class: 'market_comparison', place: { label: 'TX', state: 'TX' } },
    steps, new Map(steps.map((e) => [e, e.result])));
}

describe('priceFact on the full payload', () => {
  it('has a short form that names the sector, in the fact text\'s own figure and unit', () => {
    const s = ex(7, 'get_energy_prices', { state: 'AZ' }, full('AZ', 7.89, 12.16, 10.03));
    const f = priceFact({ ...s, p: s.result }, false);
    expect(f.text).toMatch(/AZ industrial electricity rate: 0\.0789 \$\/kWh/);   // the fact text is unchanged
    expect(f._tight).toBe('AZ industrial 0.0789 $/kWh (EIA, as of 2026-09-30)');
  });
});

describe('x03 with full access: the lead says both states\' rates', () => {
  const a = run([
    ex(6, 'get_energy_prices', { state: 'TX' }, full('TX', 6.79, 9.4, 8.2)),
    ex(7, 'get_energy_prices', { state: 'AZ' }, full('AZ', 7.89, 12.16, 10.03)),
  ]);
  it('one line carries TX and AZ, inside the headline budget', () => {
    expect(a.headline).toMatch(/industrial TX 0\.0679, AZ 0\.0789 \$\/kWh \(EIA, as of 2026-09-30\)/);
    expect(a.headline.length).toBeLessThanOrEqual(HEADLINE_MAX);
  });
  it('every number in the rate line is in a fact text (grounded), and both markets stay named', () => {
    const t0 = a.facts.map((f) => f.text).join(' ');
    for (const n of ['0.0679', '0.0789']) expect(t0).toContain(n);
  });
  it('the lead is labelled Dallas vs Phoenix', () => {
    expect(a.headline.startsWith('Dallas vs Phoenix.')).toBe(true);
  });
  it('both markets stay named and each rate stays its own fact', () => {
    expect(a.headline).toMatch(/Dallas/);
    expect(a.headline).toMatch(/Phoenix/);
    const t = a.facts.map((f) => f.text).join(' ');
    expect(t).toContain('TX industrial electricity rate: 0.0679 $/kWh');
    expect(t).toContain('AZ industrial electricity rate: 0.0789 $/kWh');
  });
});

describe('unchanged cases', () => {
  it('one state priced: no merged line', () => {
    const a = run([ex(6, 'get_energy_prices', { state: 'TX' }, full('TX', 6.79, 9.4, 8.2))]);
    expect(a.headline).not.toMatch(/industrial TX 0\.0679,/);
    expect(a.headline).toMatch(/TX industrial/);
  });
  it('different bases (one keyless retail, one full industrial) are not merged into one line', () => {
    const taste = { ok: true, tool: 'get_energy_prices', filter: { state: 'TX' }, as_of: '2026-09-30',
      taste: { headline: { name: 'retail_rate_cents_kwh', value: 7.71, unit: 'cents/kWh', sector: 'all-sector average', window: '2026', as_of: '2026-09-30' } } };
    const a = run([ex(6, 'get_energy_prices', { state: 'TX' }, taste), ex(7, 'get_energy_prices', { state: 'AZ' }, full('AZ', 7.89, 12.16, 10.03))]);
    expect(a.headline).not.toMatch(/TX 7\.71, AZ/);
  });
});
