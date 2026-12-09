// Live 2026-11-30, keyless execute_plan "how long to get power for a data center in Ohio": the answer said
// "Withheld here: data, max ttp months, results, constraint coverage and timeline." Two of those named no held data,
// and three named held data badly:
//   * max ttp months: get_refined_queue's filters_applied echo of the caller's own filter (null: none was passed),
//     nulled and marked _max_ttp_months_withheld by trimForTrial's DCHUB_GRID_HEADROOM_TIER gate (`_months$`, on in
//     production). Same fix as site_selection_canvas (Grok QA 2026-10-23 item 7, QA 2026-11-27): withhold DC Hub's
//     data, never the caller's own arguments.
//   * constraint coverage: get_power_availability_timeline's caveat list (the data's limits, in prose), cut 6 -> 3.
//   * timeline: the rows keep year and unit count; each year's MW is what is held, so the line now says so.
//   * data, results: list keys cut to a preview (search_facilities, get_refined_queue "results: 3 of 175 shown");
//     what is held is the rows past the preview, named once.
// The flag is read at module load, so it is set before the import.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withheldLine, withheldFieldLabel } from '../lib/withheld-copy.mjs';

let trimForTrial, prevFlag;
beforeAll(async () => {
  prevFlag = process.env.DCHUB_GRID_HEADROOM_TIER;
  process.env.DCHUB_GRID_HEADROOM_TIER = '1';
  ({ trimForTrial } = await import('../server.mjs'));
}, 60000);
afterAll(() => {
  if (prevFlag === undefined) delete process.env.DCHUB_GRID_HEADROOM_TIER; else process.env.DCHUB_GRID_HEADROOM_TIER = prevFlag;
});

// The live keyless filters_applied, 2026-11-30 (get_refined_queue state=OH iso=PJM).
const live = () => ({
  ok: true, count_total_matching: 175,
  filters_applied: { baseload_only: false, developer: null, fuel_type: null, geocoded_only: false, iso: 'PJM',
    max_fiber_km: null, max_ttp_months: null, min_mw: null, state: 'OH', status: 'active' },
  results: [{ project_name: 'A', iso: 'PJM', state: 'OH', estimated_ttp_months: 51 }],
});

describe('get_refined_queue filters_applied is the caller\'s own filter echo (headroom tier on)', () => {
  it('keyless trim echoes filters_applied byte-identically: no max_ttp_months withheld marker (live Ohio)', () => {
    const t = trimForTrial(live(), 'get_refined_queue');
    expect(t.filters_applied).toEqual(live().filters_applied);
    expect(JSON.stringify(t)).not.toMatch(/_max_ttp_months_(in_pro|withheld)/);
  });

  it('a filter the caller did pass echoes as passed', () => {
    const b = live(); b.filters_applied.max_ttp_months = 34;
    expect(trimForTrial(b, 'get_refined_queue').filters_applied.max_ttp_months).toBe(34);
  });

  it('the gate is on and still withholds DC Hub data in the same answer (the rows\' estimated_ttp_months)', () => {
    const t = trimForTrial(live(), 'get_refined_queue');
    const rows = Array.isArray(t.results) ? t.results : [];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.estimated_ttp_months == null)).toBe(true);
  });

  it('is scoped to this tool: another tool\'s filters_applied is trimmed as before', () => {
    const t = trimForTrial({ filters_applied: { max_ttp_months: 34 } }, 'find_sites');
    expect(t.filters_applied.max_ttp_months).toBeNull();
  });
});

// The live keyless caveat list, 2026-11-30 (get_power_availability_timeline state=OH): 3 of 6 were served.
const CAVEATS = ['generation \u2260 deliverable load: new supply is a signal, never a promise that a load can energize',
  'utility-specific study timelines (e.g. multi-year cluster studies) are not in these feeds and are not estimated',
  'large-load tariff processes and moratoria are not tracked here', 'caveat four', 'caveat five', 'caveat six'];
const timelineBody = () => ({ ok: true, state: 'OH', constraint_coverage: CAVEATS.slice(), constraint_coverage_shape: 'caveat_list',
  timeline: [1, 2, 3, 4, 5].map((y) => ({ year: 2025 + y, units: y, planned_mw: 100 * y, under_construction_mw: 10 })) });

describe('get_power_availability_timeline constraint_coverage is the data\'s own limits, served whole', () => {
  it('keyless trim serves every caveat, with no paid-total marker (live Ohio: 3 of 6)', () => {
    const t = trimForTrial(timelineBody(), 'get_power_availability_timeline');
    expect(t.constraint_coverage).toEqual(CAVEATS);
    expect(JSON.stringify(t)).not.toMatch(/_constraint_coverage_total_(in_pro|available|unlocks_at)/);
  });

  it('the same trim still withholds the yearly MW and the later years (DC Hub data)', () => {
    const t = trimForTrial(timelineBody(), 'get_power_availability_timeline');
    expect(t.timeline.length).toBeLessThan(5);
    expect(t.timeline.every((r) => r.planned_mw == null && r.under_construction_mw == null)).toBe(true);
    expect(t.timeline.every((r) => Number.isInteger(r.year) && Number.isInteger(r.units))).toBe(true);
  });

  it('is scoped to this tool: another tool\'s constraint_coverage list is trimmed as before', () => {
    const t = trimForTrial({ constraint_coverage: CAVEATS.slice() }, 'find_sites');
    expect(t.constraint_coverage.length).toBeLessThan(CAVEATS.length);
  });
});

describe('"timeline" in a withheld line names what is held', () => {
  it('the field reads as the yearly MW, not the dates', () => {
    expect(withheldFieldLabel('timeline')).toBe('yearly MW in the power timeline');
    expect(withheldLine(['estimated_ttp_months', 'timeline'])).toBe('Withheld here: time to power in months and yearly MW in the power timeline.');
    // Read back (licence_unlocks already holds the label), it stays itself.
    expect(withheldFieldLabel('yearly MW in the power timeline')).toBe('yearly MW in the power timeline');
  });
});

describe('"data" and "results" in a withheld line name the rows past the preview, once', () => {
  it('the live Ohio list reads as what is held', () => {
    expect(withheldFieldLabel('data')).toBe('the rows past this preview');
    expect(withheldFieldLabel('results')).toBe('the rows past this preview');
    expect(withheldLine(['data', 'results', 'timeline']))
      .toBe('Withheld here: the rows past this preview and yearly MW in the power timeline.');
    expect(withheldFieldLabel('the rows past this preview')).toBe('the rows past this preview');
  });
});
