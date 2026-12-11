// lead-side-clauses-1210.test.mjs — Grok QA 2026-12-10: keyless "Where can I get 50 MW of power in Texas within 24 months,
// and which ERCOT interconnection queue projects and fiber routes matter?" ran get_fiber_intel (and search_facilities,
// get_power_availability_timeline), and the lead said only the TX queue / power figures. The lead now gains one clause
// from the fiber step's returned fields, and a time to power only from a months figure a step returned.
import { describe, it, expect, afterEach } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { withLeadSideClauses, fiberClause, LEAD_SIDE_CLAUSES_FLAG } from '../lib/lead-side-clauses.mjs';

const Q = 'Where can I get 50 MW of power in Texas within 24 months, and which ERCOT interconnection queue projects and fiber routes matter?';
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', depth: 'preview', result });
// get_fiber_intel {market: dallas}, keyless, as served live 2026-12-10 (trimmed to the fields read).
const FIBER = { _entity: 'fiber', _truncated: true, _features_total_available: 145,
  citation: { as_of: '2026-05-20', cite_as: 'DC Hub, dchub.cloud — PARTIAL preview, 3 of at least 145 routes shown (as of 2026-05-20)' },
  provenance: { as_of: '2026-05-20', completeness: 'partial_preview', withheld_fields: ['coordinates', 'features'], shown: 3, total: 145 },
  features: [1, 2, 3].map((i) => ({ type: 'Feature', properties: { carrier: 'Zayo Group, LLC', name: `Zayo route #${i}`, route_type: 'long_haul' } })) };
const QUEUE = { count_total_matching: 1604, source_as_of: '2026-11-30', filters_applied: { min_mw: 50 },
  results: [{ project_name: 'x', estimated_ttp_months: null }], _estimated_ttp_months_withheld: true };
// The timeline returns supply-side signals and no months (backend routes/power_availability_timeline.py).
const TIMELINE = { ok: true, entity: 'power_availability_timeline', state: 'TX', timeline: [], sources: {} };
const run = (extra = []) => [ex(1, 'get_refined_queue', { min_mw: 50, iso: 'ERCOT', state: 'TX' }, QUEUE),
  ex(2, 'get_power_availability_timeline', { state: 'TX', mw: 50 }, TIMELINE),
  ex(5, 'get_fiber_intel', { market: 'dallas' }, FIBER), ...extra];
const tx = (steps) => buildIntentAnswer({ intent: Q, intent_class: 'capacity_search', requested_mw: 50, constraint_iso: ['ERCOT'],
  states: ['TX'], keyless: true }, steps).headline;
afterEach(() => { delete process.env[LEAD_SIDE_CLAUSES_FLAG]; });

describe('fiber clause in the siting lead (Texas, live shape)', () => {
  it('the lead names the fiber read: count, shown, ingest date, and the JSON pointer for names', () => {
    const h = tx(run());
    expect(h).toContain('Fiber: at least 145 routes on record for Dallas, 3 shown here (get_fiber_intel, ingested as of 2026-05-20); '
      + 'route names and carriers are in the JSON steps.');
    // No carrier is named in the lead and no verdict word is written by the clause.
    expect(h).not.toContain('Zayo');
  });
  it('withheld months add no time-to-power clause; a returned months figure does', () => {
    expect(tx(run())).not.toMatch(/Time to power:/);
    const q = { ...QUEUE, results: [{ estimated_ttp_months: 32.6 }, { estimated_ttp_months: 32.6 }] };
    const steps = run(); steps[0] = ex(1, 'get_refined_queue', { min_mw: 50, iso: 'ERCOT', state: 'TX' }, q);
    const h = withLeadSideClauses('Lead.', { steps: steps.map((e) => ({ tool: e.tool, args: e.args, p: e.result })), queueTtp: { lo: 32.6, hi: 32.6 } });
    expect(h).toContain('Time to power: 32.6 months (estimated_ttp_months on the queue rows shown).');
    const own = withLeadSideClauses('Lead.', { steps: [{ tool: 'get_power_availability_timeline', args: {}, p: { time_to_power_months: 30 } }] });
    expect(own).toBe('Lead. Time to power: 30 months (get_power_availability_timeline).');
  });
  it('no fiber step: the search_facilities step gives the clause', () => {
    const fac = { _entity: 'facilities', facilities: [], count: 0, total: 0 };
    const h = withLeadSideClauses('Lead.', { steps: [{ tool: 'search_facilities', args: { city: 'Dallas' }, p: fac }] });
    expect(h.startsWith('Lead. Facilities: ')).toBe(true);
  });
  it('a fiber step with no count points at the JSON steps; kill switch restores the old lead', () => {
    expect(fiberClause({ args: { market: 'dallas' }, p: {} })).toBe('Fiber for Dallas: the routes this run read are in the JSON steps (get_fiber_intel).');
    process.env[LEAD_SIDE_CLAUSES_FLAG] = '0';
    expect(tx(run())).not.toContain('Fiber:');
  });
});
