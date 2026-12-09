// Card 101486 (QA answer bench x03 anon, `energy_side`, 2026-12-09 planner 5.94): "Compare Dallas and Phoenix for a 50 MW
// AI campus: data center supply, grid headroom and power prices" led with both markets' whole facility lines and then
// "Power: 2 dated figures in facts[]." The asked TX price (7.71 cents/kWh) was already in facts[] for the anonymous
// caller; it did not fit the 300-character headline. Each market's line now takes its tight form before an asked power
// side is dropped. No new figure is served: the price was already in facts[].
import { describe, it, expect } from 'vitest';
import { buildCrossDomainAnswer, HEADLINE_MAX } from '../lib/cross-domain-answer.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const intel = (id, name, n, v) => ({ success: true, market: { id, name }, as_of: '2026-12-09T12:00:00Z',
  stats: { facility_count: n }, siting: { mw: { verified: v } } });
const steps = [
  ex(3, 'get_market_intel', { market: 'dallas' }, intel('dallas', 'Dallas', 344, { operational_mw: 1166, under_construction_mw: 1375, planned_mw: 1095 })),
  ex(4, 'get_market_intel', { market: 'phoenix' }, intel('phoenix', 'Phoenix', 239, { operational_mw: 1397, under_construction_mw: 814 })),
  ex(6, 'get_energy_prices', { state: 'TX' }, { ok: true, tool: 'get_energy_prices', filter: { state: 'TX' }, as_of: '2026-09-30',
    taste: { headline: { name: 'retail_rate_cents_kwh', value: 7.71, unit: 'cents/kWh', sector: 'all-sector average', window: '2026', as_of: '2026-09-30' } } }),
];
const ctx = { intent: 'Compare Dallas and Phoenix for a 50 MW AI campus: data center supply, grid headroom and power prices.',
  intent_class: 'market_comparison', place: { label: 'TX', state: 'TX' } };

describe('x03: two markets plus an asked price fit the headline', () => {
  const a = buildCrossDomainAnswer(ctx, steps, new Map(steps.map((e) => [e, e.result])));
  it('the lead pairs the asked price with its figure', () => {
    expect(a.headline).toMatch(/Power: [^.]*7\.71 cents\/kWh/);
    expect(a.headline).not.toMatch(/dated figures? in facts\[\]/);
    expect(a.headline.length).toBeLessThanOrEqual(HEADLINE_MAX);
  });
  it('each market keeps its own count and operational MW', () => {
    expect(a.headline).toContain('Dallas 344 facilities, 1,166 MW operational');
    expect(a.headline).toContain('Phoenix 239 facilities, 1,397 MW operational');
  });
  it('the construction and planned MW stay in facts[]', () => {
    expect(a.facts.map((f) => f.text).join(' ')).toContain('1,375 MW under construction');
  });
});
