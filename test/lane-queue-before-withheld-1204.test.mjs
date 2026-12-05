// A dated power figure the run read goes ahead of a "withheld" note in a place answer's lead.
// Fixture mirrors the live keyless read of 2026-12-05 (planner 5.87).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });

describe('ERCOT time to power, keyless: the dated queue count leads the withheld note', () => {
  // As production runs: the facility line says it is a slice, which is what left room for one power item only.
  const old = process.env.DCHUB_PLAN_FACILITY_LEAD_V1;
  beforeAll(() => { process.env.DCHUB_PLAN_FACILITY_LEAD_V1 = '1'; });
  afterAll(() => { if (old === undefined) delete process.env.DCHUB_PLAN_FACILITY_LEAD_V1; else process.env.DCHUB_PLAN_FACILITY_LEAD_V1 = old; });
  const q = 'How soon can a 100 MW load get power in ERCOT, and which Texas metros already have the most data center capacity?';
  const fac = (name, city) => ({ name, city, state: 'TX', as_of: '2026-12-04' });
  const run = (queue) => {
    const exs = [ex(1, 'search_facilities', { state: 'TX', min_capacity_mw: 100, limit: 10 },
      { data: [fac('Amazon Horizon Junction (Floydada)', 'Floydada'), fac('Nexus Hubbard Campus (Nexus Apex)', 'Hubbard'), fac('Amazon Project Eagle (Boling)', 'Boling')], total_matching: null }),
    ...(queue ? [ex(2, 'get_refined_queue', { state: 'TX', iso: 'ERCOT' }, { count_total_matching: 1697, filters_applied: { iso: 'ERCOT', state: 'TX', min_mw: 0 },
      freshness_by_iso: { ERCOT: { source_as_of: '2026-11-30T00:00:00+00:00', source_as_of_basis: 'source_file_date' } }, results: [] })] : []),
    ex(3, 'get_power_availability_timeline', { state: 'TX', mw: 100 }, { state: 'TX', timeline: [{ year: 2026, cumulative_firm_signal_mw: null, under_construction_mw: null, units: 5 }] })];
    return buildCrossDomainAnswer({ intent: q, intent_class: 'dc_power_place', requested_mw: 100, place: { label: 'TX', state: 'TX' } }, exs, new Map(exs.map((e) => [e, e.result])));
  };
  it('names the grid the question named and states the queue count with its date', () => {
    const a = run(true);
    expect(a.headline).toContain('3 facilities in TX in this read (the total matching was not served), e.g. Amazon Horizon Junction (Floydada)');
    expect(a.headline).toMatch(/^TX \(ERCOT\)\./);
    expect(a.headline).toMatch(/Power: [^.]*1,697 [^.]*requests \(as of 2026-11-30\)/);
    expect(a.facts.some((f) => f.withheld && /firm-supply MW by year is withheld/.test(f.text))).toBe(true);
  });
  it('control: with no power figure read, the withheld note still leads', () => {
    expect(run(false).headline).toContain('Power: TX firm-supply MW (EIA-860M) withheld at this access level');
  });
});
