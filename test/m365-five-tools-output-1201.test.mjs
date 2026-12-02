// Microsoft 365 validation (ticket 5864963, report of 2026-11-26): five /mcp/core actions "not returning the
// expected output" (find_sites, rank_markets, grid_power, plan_and_answer, facility_lookup). Probed live on
// 2026-12-01, all five answered, but three summaries misled a reader who sees only the top line:
//   * plan_and_answer("how soon can a 100 MW load get power in ERCOT") summarised step counts, not one figure;
//   * facility_lookup("Arizona over 50 MW") listed rows the source had NOT filtered by MW, and said nothing;
//     names holding commas ("Chandler, AZ, PHX1-PHX8") ran together into one unreadable list;
//   * withheld-field lists named internal markers ("_locked_fields") and row lists ("data").
// Shapes below are copied from the live 2026-12-01 responses, values included.
import { describe, it, expect } from 'vitest';
import * as C from '../lib/core-profile.mjs';

const asResult = (p) => ({ content: [{ type: 'text', text: JSON.stringify(p) }], structuredContent: p });
const deps = (payload) => ({
  delegate: async () => asResult(payload),
  async siteHeadline() { return { ok: false }; },
  async resolveLocation() { return { ok: false }; },
});
const run = async (name, args, payload) => {
  const out = await C.CORE_TOOLS.find((t) => t.name === name).run(args, deps(payload));
  return out.structuredContent || out;
};

const PLAN = {
  _entity: 'plan_execution', ok: true, intent: 'how soon can a 100 MW load get power in ERCOT', intent_class: 'grid_headroom',
  provenance: { source: 'DC Hub', as_of: '2026-12-01T20:00:00Z' },
  executed: [{
    step: 1, derived_from: 'get_grid_intelligence', args: { iso: 'ERCOT' }, status: 'executed', depth: 'preview',
    result: {
      ok: true, iso: 'ERCOT', as_of: '2026-12-01T20:00:00Z',
      taste: {
        headline: { name: 'demand_mw', value: 49797, unit: 'MW', window: '2026-12-01T20', as_of: '2026-12-01T20:00:00Z' },
        band: { constraint: null, excess_power: null },
        share: { name: 'renewable_share_pct', value: 52.7, unit: '%', window: '2026-12-01T20:15:00Z' },
      },
    },
  }, { step: 2, derived_from: 'get_power_availability_timeline', status: 'executed', result: { ok: true } }],
};

const FACILITIES = {
  _entity: 'facility', success: true, preview_scope: { shown: 3, total: 5 }, total_matching: null,
  provenance: { source: 'DC Hub facilities registry', as_of: '2026-03-30' },
  data: [
    { name: 'Chandler, AZ, PHX1-PHX8', provider: 'CyrusOne', city: 'Chandler', state: 'AZ' },
    { name: 'Aligned Energy Data Center', provider: 'Aligned', city: 'Phoenix', state: 'AZ' },
    { name: 'Phoenix, AZ', provider: 'Flexential', city: 'Phoenix', state: 'AZ' },
  ],
  _data_total_in_pro: 5,
  _params_not_applied: ['min_capacity_mw'],
  _params_note: 'Capacity and facility-tier filters apply to callers who can read those fields; they were not applied to this search.',
};

describe('M365 five tools: the summary carries what the result says', () => {
  it('plan_and_answer leads with the figures its steps published', async () => {
    const env = await run('plan_and_answer', { intent: 'how soon can a 100 MW load get power in ERCOT' }, PLAN);
    expect(env.summary).toContain('ERCOT demand 49797 MW (2026-12-01T20), renewable share 52.7% (2026-12-01T20:15:00Z); steps run 2');
    expect(env.summary).not.toMatch(/get_[a-z_]+/);
  });

  it('plan_and_answer with no published figure keeps the step-count lead', async () => {
    const env = await run('plan_and_answer', { intent: 'x y z' }, { ...PLAN, executed: [{ step: 1, status: 'executed', derived_from: 'rank_markets', result: { ok: true } }] });
    expect(env.summary).toMatch(/^Plan for "x y z": steps run 1, complete 1/);
  });

  it('facility_lookup says a filter the source did not apply, in unavailable and in the summary', async () => {
    const env = await run('facility_lookup', { state: 'AZ', min_capacity_mw: 50 }, FACILITIES);
    expect(env.unavailable).toContainEqual({ factor: 'min_capacity_mw', status: 'not_applied', reason: FACILITIES._params_note });
    expect(env.summary).toContain('Not served: min capacity mw (not applied).');
  });

  it('facility_lookup quotes each name and adds its operator, so names with commas stay one record', async () => {
    const env = await run('facility_lookup', { state: 'AZ' }, FACILITIES);
    expect(env.summary).toContain('first listed "Chandler, AZ, PHX1-PHX8" (CyrusOne), "Aligned Energy Data Center" (Phoenix), "Phoenix, AZ" (Flexential).');
  });

  it('find_sites (areas) describes the first area from the fields its row carries', async () => {
    const row = { lat: 32.1, lon: -102.4, anchor: { type: 'substation', kv_band: '345-499 kV' }, fiber_distance_km: 0.49, gas_distance_km: 6.46, market: { market: 'Midland\u2013Odessa' } };
    const env = await run('find_sites', { state: 'TX', capacity_mw: 200 }, { anchors_considered: 10, candidates: [row] });
    expect(env.summary).toContain('Search areas in TX: first area near 32.1,-102.4 (345-499 kV substation, fiber route 0.49 km, gas 6.46 km, nearest scored market Midland-Odessa); areas shown 1');
    const bare = await run('find_sites', { state: 'TX' }, { anchors_considered: 10, candidates: [{ lat: 32.1, lon: -102.4, gas_distance_km: null, market: null }] });
    expect(bare.summary).toContain('first area near 32.1,-102.4; areas shown 1');
    const none = await run('find_sites', { state: 'TX' }, { anchors_considered: 0, candidates: [] });
    expect(none.summary).not.toMatch(/first area|undefined|null/);
  });

  it('the withheld list names no internal marker and no row list', () => {
    const s = C.composeSummary({ tool: 't', lead: 'Lead', level: 'preview', withheld_fields: ['_locked_fields', 'anchor.name', 'data'], withheld_rows: { data: 5 } });
    expect(s).toContain('Withheld at this access level: anchor.name.');
    expect(s).not.toMatch(/_locked_fields|\bdata\b/);
    const rowsOnly = C.composeSummary({ tool: 't', lead: 'Lead', level: 'preview', withheld_fields: ['data'], withheld_rows: { data: 5 } });
    expect(rowsOnly).toContain('This is a partial result: some fields or rows are withheld at this access level.');
  });
});
