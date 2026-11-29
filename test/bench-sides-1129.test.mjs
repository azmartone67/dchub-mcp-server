// bench-sides-1129.test.mjs — QA answer bench 2026-11-29, checks `dc_side` / `energy_side`: some lead sentence pairs a
// data-center word with a figure, and some pairs an energy metric with a figure.
//   x07/x08: a market_check headline was the DCPI verdict alone though the run read the market and its grid.
import { describe, it, expect } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';

const NOW = Date.parse('2026-11-29T01:00:00Z');
const step = (tool, args, p, status = 'executed') => ({ tool, args, status, result: p });
const ctx = (intent, intent_class, extra = {}) => ({ intent, intent_class, constraint_iso: [], resolution_gap: null, ...extra });
const dcpi = step('get_market_dcpi_rank', { market_slug: 'columbus' }, { verdict: 'CAUTION', composite_score: 41.2, market_slug: 'columbus', as_of: '2026-11-28' });
const intel = step('get_market_intel', { market: 'columbus' }, {
  as_of: '2026-10-13', market: { id: 'columbus', name: 'Columbus' }, stats: { facility_count: 112, total_power_mw: 2111, mw_reporting_count: 12 } });
const prices = step('get_energy_prices', { state: 'OH' }, { filter: { state: 'OH' }, as_of: '2026-09-30', industrial_rate_kwh: 8.71 });
const Q = 'Is Columbus a good market for a 60 MW data center?';
const DC = /\b(?:data\s*cent|facilit|MW\b)/i;
const ENERGY = /\b(?:electricity|rate|cents\/kWh|demand|headroom|time to power)\b/i;

describe('market_check headline carries each side the run read', () => {
  it('the verdict, then the market brief, then the price, each with its own figure and date', () => {
    const a = buildIntentAnswer(ctx(Q, 'market_outlook', { constraint_iso: ['PJM'] }), [dcpi, intel, prices], null, NOW);
    expect(a.kind).toBe('market_check');
    expect(a.headline).toMatch(/^Columbus: DCPI CAUTION \(41\.2\)\./);
    expect(a.headline).toContain('Columbus: 112 facilities tracked, 2,111 MW across the 12 that report capacity (a floor) (DC Hub market data, as of 2026-10-13).');
    expect(a.headline).toContain('OH industrial electricity rate: 8.71 cents/kWh (EIA, as of 2026-09-30).');
    expect(DC.test(a.headline) && ENERGY.test(a.headline)).toBe(true);
  });
  it('a side the run did not read adds nothing (no invented line)', () => {
    const a = buildIntentAnswer(ctx(Q, 'market_outlook', { constraint_iso: ['PJM'] }), [dcpi], null, NOW);
    expect(a.headline).toBe('Columbus: DCPI CAUTION (41.2).');
  });
});

// x06/x01: the capacity_grid shortlist named markets and verdicts with no data-center figure.
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';
describe('capacity_grid says how many DCPI-scored markets cleared the verdict filter', () => {
  const canvas = { ok: true, product: 'Site Selection Canvas', universe: 334, matched: 130, as_of: '2026-11-28',
    applied_filters: { verdicts: ['BUILD', 'CAUTION'] },
    shortlist: [{ market: 'Midland–Odessa', state: 'TX', iso: 'ERCOT', slug: 'midland-tx', verdict: 'BUILD' }] };
  const run = (c) => {
    const executed = [{ step: 1, tool: 'site_selection_canvas', args: { capacity_mw: 50 }, status: 'executed', result: c },
      { step: 2, tool: 'get_interconnection_queue', args: { iso: 'ERCOT' }, status: 'executed',
        result: { ok: true, iso: 'ERCOT', as_of: '2026-11-17', taste: { headline: { name: 'queued_generation_gw', value: 461.4, unit: 'GW', as_of: '2026-10-31' } } } }];
    return buildCrossDomainAnswer({ intent: 'Where can I get 50 MW of colocation capacity and what does grid headroom look like there?',
      intent_class: 'capacity_grid', requested_mw: 50 }, executed, new Map(executed.map((e) => [e, e.result])));
  };
  it('the count is in the headline after the asked queue, and is a dated fact', () => {
    const a = run(canvas);
    expect(a.headline).toContain('DCPI BUILD/CAUTION: 130 of 334 scored markets.');
    expect(a.headline.indexOf('ERCOT queue 461.4 GW')).toBeGreaterThan(-1);
    expect(a.headline.indexOf('ERCOT queue')).toBeLessThan(a.headline.indexOf('DCPI BUILD/CAUTION'));
    expect(a.facts.map((f) => f.text)).toContain('130 of 334 DCPI-scored US data-center markets rate BUILD or CAUTION (DC Hub site-selection canvas, as of 2026-11-28).');
  });
  it('no verdict filter or no universe: no count (nothing to say it against)', () => {
    expect(run({ ...canvas, applied_filters: {} }).headline).not.toMatch(/of 334/);
    expect(run({ ...canvas, universe: undefined }).headline).not.toMatch(/DCPI-scored/);
  });
});

// x08: a one-market outlook that asks price reads the state's retail rate (market_outlook step 4).
import { _planQuery } from '../server.mjs';
describe('market_outlook reads the state retail rate when the question asks price', () => {
  const tools = (q) => _planQuery(q, {}).recommended_sequence.map((s) => s.tool);
  it('x08: "Georgia Power grid and price conditions" for Atlanta adds get_energy_prices for GA', () => {
    const p = _planQuery('How does the Atlanta data center market look for a 30 MW deployment, and what are Georgia Power grid and price conditions?', {});
    const st = p.recommended_sequence.find((s) => s.tool === 'get_energy_prices');
    expect(st && st.args_hint).toEqual({ state: 'GA' });
  });
  it('no price word, or a bare "rate": no price step', () => {
    expect(tools('What is the data center power outlook for Atlanta?')).not.toContain('get_energy_prices');
    expect(tools('What is the data center vacancy rate outlook for Atlanta?')).not.toContain('get_energy_prices');
  });
});

// x04: "get power" is no grid noun to crossDomainAsk, so a dc_power_place run composed no answer and the lead fell back
// to raw facts. The class itself (the planner read both sides) is enough.
import { crossDomainAsk } from '../lib/cross-domain-answer.mjs';
describe('dc_power_place composes its answer without a grid noun in the question', () => {
  const X04 = 'How soon can a 100 MW load get power in ERCOT, and which Texas metros already have the most data center capacity?';
  const exs = [
    { step: 1, tool: 'get_market_intel', args: { market: 'dallas' }, status: 'executed', result: { success: true, market: { id: 'dallas', name: 'Dallas' }, as_of: '2026-11-03',
      stats: { facility_count: 367, total_power_mw: 4012, mw_reporting_count: 90 } } },
    { step: 2, tool: 'get_grid_intelligence', args: { iso: 'ERCOT' }, status: 'executed', result: { ok: true, iso: 'ERCOT', as_of: '2026-11-25T00:00:00Z',
      taste: { headline: { name: 'demand_mw', value: 52574, unit: 'MW', as_of: '2026-11-25T00:00:00Z' } } } },
  ];
  it('the question alone is not a cross-domain ask (the guard this fixes)', () => { expect(crossDomainAsk(X04)).toBe(false); });
  it('the dc_power_place class still gets a composed answer naming both sides', () => {
    const a = buildCrossDomainAnswer({ intent: X04, intent_class: 'dc_power_place', place: { label: 'Texas', state: 'TX', iso: 'ERCOT' } }, exs, new Map(exs.map((e) => [e, e.result])));
    expect(a).not.toBeNull();
    expect(a.headline).toMatch(/367 facilities|4,012 MW/);
  });
});
