// Grok product spec 2026-12-11 item 1: keyless execute_plan("100 MW in PJM within 24 months") routed to grid_headroom,
// ran the PJM grid, queue and refined-queue reads and no DCPI read, so the answer carried no BUILD/CAUTION/AVOID
// verdict. A grid named with a size and a deadline now also reads site_selection_canvas region=<ISO> (that grid's
// markets with their published verdicts), and the fact header's SUMMARY leads with those verdicts.
// Kill: DCHUB_GRID_ISO_CANVAS=0. (Boise, the spec's other prompt, already returns its verdict since mcp!142.)
import { describe, it, expect, afterEach } from 'vitest';
import { _planQuery, _gridIsoCanvasStep, _ctxALS } from '../server.mjs';
import { DIRECTORY_PROFILE } from '../lib/chatgpt-directory.mjs';
import { CLAUDE_PROFILE } from '../lib/claude-directory.mjs';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';

const seq = (p) => p.recommended_sequence.map((s) => [s.tool, s.args_hint]);

describe('planner: a grid with a size and a deadline reads that grid\'s DCPI verdicts', () => {
  afterEach(() => { delete process.env.DCHUB_GRID_ISO_CANVAS; });
  it('"100 MW in PJM within 24 months" runs the canvas held to PJM, beside the grid reads', () => {
    const p = _planQuery('100 MW in PJM within 24 months', {});
    expect(p.intent_class).toBe('grid_headroom');
    expect(seq(p)).toContainEqual(['site_selection_canvas', { region: 'PJM', capacity_mw: 100, max_months: 24, limit: 5 }]);
    expect(seq(p).map((x) => x[0]).slice(0, 3)).toEqual(['get_grid_intelligence', 'get_interconnection_queue', 'get_refined_queue']);
    expect(JSON.stringify(p.recommended_sequence)).not.toMatch(/<[^>]*market[^>]*>/);   // nothing left unresolved
  });
  it('no deadline or no size: no canvas step', () => {
    expect(seq(_planQuery('grid headroom in PJM', {})).map((x) => x[0])).not.toContain('site_selection_canvas');
    expect(_gridIsoCanvasStep({ mw: 100 }, 'PJM')).toEqual([]);
    expect(_gridIsoCanvasStep({ deadline: { months: 24 } }, 'PJM')).toEqual([]);
  });
  it('kill switch DCHUB_GRID_ISO_CANVAS=0', () => {
    process.env.DCHUB_GRID_ISO_CANVAS = '0';
    expect(seq(_planQuery('100 MW in PJM within 24 months', {})).map((x) => x[0])).not.toContain('site_selection_canvas');
  });
});

describe('fact header: the published verdicts lead', () => {
  const canvas = { step: 4, tool: 'site_selection_canvas', status: 'executed', args: { region: 'PJM', capacity_mw: 100, max_months: 24, limit: 5 },
    result: { shortlist: [], max_months_applied: true, empty_result: { markets_in_region: 7, verdict_counts: { AVOID: 7, BUILD: 0, CAUTION: 0 },
      excluded_top: [{ market: 'Laurel', state: 'MD', verdict: 'AVOID' }, { market: 'Linthicum Heights', state: 'MD', verdict: 'AVOID' }] } } };
  const queue = { step: 2, tool: 'get_interconnection_queue', status: 'executed', args: { iso: 'PJM' },
    result: { iso: 'PJM', queued_generation_gw: 373.1, source_as_of_basis: 'live_feed_fetch_date', last_refreshed: '2026-12-10T12:00:00Z' } };
  const plan = { _entity: 'plan_execution', intent: '100 MW in PJM within 24 months', intent_class: 'grid_headroom', executed: [queue, canvas] };
  it('SUMMARY opens on the PJM DCPI verdict counts, then the queue', () => {
    const s = (buildPlanFactHeader(plan) || '').split('\n').find((l) => l.startsWith('SUMMARY: '));
    expect(s).toMatch(/^SUMMARY: DCPI on PJM for 100 MW within 24 months, 7 markets scored, 0 BUILD, 0 CAUTION, 7 AVOID \(Laurel MD AVOID\) \| Generation queue 373\.1 GW/);
  });
  it('a long SOURCE line drops trailing SUMMARY segments, never the verdicts', () => {
    const g = { step: 1, tool: 'get_grid_intelligence', status: 'executed', args: { iso: 'PJM' }, result: { iso: 'PJM', as_of: '2026-12-10T21:00:00-07:00' } };
    const intel = { step: 5, tool: 'get_market_intel', status: 'executed', args: { market: 'northern-virginia' },
      result: { market: 'Northern Virginia', as_of: '2026-09-30', time_to_power_months: 48,
        siting: { mw: { verified: { operational_mw: 4321, under_construction_mw: 1234, planned_mw: 5678 } } } } };
    const p3 = { ...plan, executed: [g, queue, canvas, intel] };
    const h = buildPlanFactHeader(p3);
    expect(h.length).toBeLessThanOrEqual(320);
    expect(h).toMatch(/SUMMARY: DCPI on PJM for 100 MW within 24 months, 7 markets scored, 0 BUILD, 0 CAUTION, 7 AVOID/);
    expect(h).not.toMatch(/MW planned/);   // the trailing tally gave way
  });
  it('a shortlist with verdicts is counted from its rows', () => {
    const p2 = { ...plan, executed: [{ ...canvas, args: { region: 'ERCOT', capacity_mw: 100, max_months: 24 },
      result: { shortlist: [{ market: 'Abilene', state: 'TX', verdict: 'BUILD' }, { market: 'Amarillo', state: 'TX', verdict: 'CAUTION' }] } }] };
    expect(buildPlanFactHeader(p2)).toMatch(/SUMMARY: DCPI on ERCOT for 100 MW within 24 months, 2 markets scored, 1 BUILD, 1 CAUTION, 0 AVOID \(Abilene TX BUILD\)/);
  });
});

describe('the ISO canvas read leaves the directory and Claude profiles untouched (review 2026-12-11)', () => {
  it('no canvas step on /mcp/chatgpt or /mcp/claude; the step on /mcp', () => {
    const d = { mw: 100, deadline: { months: 24 } };
    for (const profile of [DIRECTORY_PROFILE, CLAUDE_PROFILE]) {
      expect(_ctxALS.run({ profile }, () => _gridIsoCanvasStep(d, 'PJM')), String(profile)).toEqual([]);
    }
    expect(_ctxALS.run({ profile: null }, () => _gridIsoCanvasStep(d, 'PJM'))).toHaveLength(1);
  });
});
