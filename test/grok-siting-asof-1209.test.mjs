// grok-siting-asof-1209.test.mjs — Grok "200 MW siting chain VA/PJM" 2026-12-09, item 1c. Pure functions, no network.
//
// Live 2026-12-09 07:54Z: execute_plan(intent="Evaluate a 200 MW data center site in Virginia (PJM)", state=VA, iso=PJM,
// capacity_mw=200, market=northern-virginia) ran a grid_headroom plan whose pairing step read get_market_intel and no
// DCPI card, and its header read "AS_OF: 2026-09-30 | OLDEST_INPUT: Northern Virginia market intel (utilities layer)"
// while cite_as said 2026-12-09. (1) A pinned market reads its DCPI card before the brief. (2) A date held only by a
// pairing side read does not date the whole answer: AS_OF is the newest dated read (cite_as's date) and the side read is
// named beside it as the oldest input, with its own date.
import { describe, it, expect } from 'vitest';
import { buildProvenance, buildCitation } from '../lib/attribution.mjs';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';
import { planLeadText } from '../lib/plan-lead-text.mjs';
import { _planQuery } from '../server.mjs';

const INTENT = 'Evaluate a 200 MW data center site in Virginia (PJM)';
const PAIR_INTENT = 'power availability for 200 MW in Virginia';
const CTX = { state: 'VA', iso: 'PJM', capacity_mw: 200, market: 'northern-virginia' };

describe('item 1c (1): a pinned market reads its DCPI card before the market brief', () => {
  // Planner on main since mcp!120 (12-09) plans 'Evaluate a 200 MW data center site ...' as capacity_search,
  // which reads get_market_dcpi_rank in its base plan and adds no brief. Grok's own item 1 wording still takes
  // the grid_headroom path this change orders, so the tests use it.
  it('market=northern-virginia: get_market_dcpi_rank runs before get_market_intel', () => {
    const sc = _planQuery(PAIR_INTENT, CTX);
    const tools = sc.recommended_sequence.map((s) => s.tool);
    expect(tools).toContain('get_market_dcpi_rank');
    expect(tools).toContain('get_market_intel');
    expect(tools.indexOf('get_market_dcpi_rank')).toBeLessThan(tools.indexOf('get_market_intel'));
    const d = sc.recommended_sequence.find((s) => s.tool === 'get_market_dcpi_rank');
    expect(d.args_hint).toEqual({ market_slug: 'northern-virginia' });
    // The pairing record still names the brief, by its own step number.
    const intel = sc.recommended_sequence.find((s) => s.tool === 'get_market_intel');
    expect(sc.pairing.tool).toBe('get_market_intel');
    expect(sc.pairing.step).toBe(intel.step);
  });

  it('a market bound from the text alone is unchanged: one pairing step, no DCPI card added', () => {
    const sc = _planQuery('power availability for 200 MW in Northern Virginia', { capacity_mw: 200 });
    const paired = sc.recommended_sequence.filter((s) => s.pair_side);
    expect(paired.map((s) => s.tool)).toEqual(['get_market_intel']);
  });
});

const NOW = Date.parse('2026-12-09T08:00:00Z');
const ex = (step, tool, args, result, extra = {}) => ({ step, tool, args, status: 'executed', result, ...extra });
const grid = ex(1, 'get_grid_intelligence', { iso: 'PJM' }, { iso: 'PJM', as_of: '2026-12-09T07:01:18.655Z', demand_mw: 95708 });
const queue = ex(2, 'get_interconnection_queue', { iso: 'PJM' }, { iso: 'PJM', as_of: '2026-12-08T12:00:00Z', total_gw: 373.1 });
const intel = (pair) => ex(4, 'get_market_intel', { market: 'northern-virginia' }, {
  market: 'northern-virginia', as_of: '2026-12-09T06:00:00Z',
  siting: { utilities: { as_of: '2026-09-30', territories: 3 }, counts: { as_of: '2026-11-12', facilities: 590 } },
}, pair ? { pair_side: 'data_center' } : {});
const plan = (pair) => {
  const p = { _entity: 'plan_execution', intent: INTENT, intent_class: 'grid_headroom', constraint_iso: ['PJM'],
    executed: [grid, queue, intel(pair)] };
  p.provenance = buildProvenance(p, { toolName: 'execute_plan', now: NOW });
  p.citation = buildCitation(p, { toolName: 'execute_plan', now: NOW }, p.provenance);
  p.cite_as = p.citation.cite_as;
  p.fact_header = buildPlanFactHeader(p);
  return p;
};

describe('item 1c (2): a side read\'s old date does not date the whole answer', () => {
  it('the oldest input is the side read: AS_OF is the newest read, the 2026-09-30 layer is named and dated beside it', () => {
    const p = plan(true);
    expect(String(p.provenance.as_of).slice(0, 10)).toBe('2026-09-30');   // provenance keeps the oldest
    const l0 = p.fact_header.split('\n')[0];
    expect(l0).not.toMatch(/\| AS_OF: 2026-09-30/);
    expect(l0).toMatch(/^SOURCE: DC Hub \(dchub\.cloud\) \| AS_OF: 2026-12-09T00:01-07:00 \| AS_OF_BASIS: newest dated read \| OLDEST_INPUT: Northern Virginia market intel \(utilities layer\) \| OLDEST_INPUT_AS_OF: 2026-09-30/);
  });

  it('fact_header AS_OF and cite_as name the same day', () => {
    const p = plan(true);
    const asOf = /\| AS_OF: (\d{4}-\d{2}-\d{2})/.exec(p.fact_header)[1];
    expect(p.cite_as).toContain(`as of ${asOf}`);
  });

  it('the lead names the oldest input with its own date', () => {
    const p = plan(true);
    const lead = planLeadText(p) || '';
    const text = typeof lead === 'string' ? lead : JSON.stringify(lead);
    expect(text).toContain('as of 2026-12-09 (newest dated read; oldest input: Northern Virginia market intel (utilities layer), as of 2026-09-30)');
  });

  it('when a step that answers the question holds the oldest date, AS_OF stays that date (unchanged)', () => {
    const p = plan(false);
    expect(p.fact_header.split('\n')[0]).toBe('SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-09-30 | OLDEST_INPUT: Northern Virginia market intel (utilities layer)');
  });
});
