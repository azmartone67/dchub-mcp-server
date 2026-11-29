// bench-no-contradiction-1129.test.mjs — forced bench 2026-11-29 05:55Z (dchub-backend run 46230490834), x04 paid
// `no_contradiction`: the dc_power_place lead quoted "TX 2026 firm-supply signal: 16,796 MW" and ended "Not established:
// No time-to-power figure for TX came back in this run", which reads as TX having no figure. With a served power
// figure for the place, the gap now names the missing metric and says none of the answer's figures is one. Graded with the
// bench's own gradeAnswer (lib/engine-grade.mjs).
import { describe, it, expect } from 'vitest';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';
import { gradeAnswer, PASS } from '../lib/engine-grade.mjs';

const X04 = 'How soon can a 100 MW load get power in ERCOT, and which Texas metros already have the most data center capacity?';
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const FAC = ex(1, 'search_facilities', { state: 'TX', min_capacity_mw: 100, limit: 10 },
  { total: 78, results: [{ name: 'Yondr Lancaster TX Campus', city: 'Lancaster', state: 'TX', as_of: '2026-03-30' }] });
const TL = (mw) => ex(2, 'get_power_availability_timeline', { state: 'TX', mw: 100 },
  { state: 'TX', sources: { planned_generators: { vintage: '2026-11-23' } }, timeline: [{ year: 2026, cumulative_firm_signal_mw: mw, units: 5 }] });
const build = (exs) => buildCrossDomainAnswer({ intent: X04, intent_class: 'dc_power_place', place: { state: 'TX' } }, exs, null);
const grade = (a, exs) => gradeAnswer({ id: 'x04', set: 'xd', intent: X04, sides: ['dc', 'energy'], require_figure: false },
  { result: { content: [{ type: 'text', text: a.headline }], structuredContent: { _entity: 'plan_execution', executed: exs, facts: a.facts } } });

describe('x04 paid: a served TX power figure and no time to power', () => {
  const exs = [FAC, TL(16796)];
  const a = build(exs);
  it('the gap names the missing metric and what the served figure is', () => {
    expect(a.headline).toContain('16,796 MW');
    expect(a.not_established[0]).toBe("Time to power for TX: none came back in this run (none of this answer's figures is a time to power).");
    expect(a.headline).toContain('Not established: Time to power for TX: none came back in this run');
    expect(a.headline).not.toMatch(/No time-to-power figure for TX/);
  });
  it('no_contradiction passes', () => {
    expect(grade(a, exs).checks.no_contradiction.status).toBe(PASS);
  });
});

describe('firm supply withheld: the facility count is still a TX figure', () => {
  it('the same gap, and no contradiction with "78 facilities in TX"', () => {
    const exs = [FAC, ex(2, 'get_power_availability_timeline', { state: 'TX', mw: 100 },
      { state: 'TX', timeline: [{ year: 2026, cumulative_firm_signal_mw: null, under_construction_mw: null, units: 11 }] })];
    const a = build(exs);
    expect(a.not_established[0]).toBe("Time to power for TX: none came back in this run (none of this answer's figures is a time to power).");
    expect(a.headline).toContain('Not established: Time to power for TX: none came back in this run');
    expect(grade(a, exs).checks.no_contradiction.status).toBe(PASS);
  });
});

// The live paid x04 shape (bench #2, 06:34Z): ranked metros, facilities, the ERCOT queue slice and firm supply fill the
// 300 characters, so the gap reaches the lead only with the time-to-power gap allowance (ttpGap).
describe('x04 paid, live-shaped: the gap still reaches a full lead', () => {
  const ROWS = [['Ashburn', 'VA', 5793], ['Dallas', 'TX', 1268], ['San Antonio', 'TX', 897], ['Plano', 'TX', 814], ['Irving', 'TX', 460], ['Houston', 'TX', 388]];
  const RANK = ex(1, 'rank_markets', { criteria: 'most_capacity', region: 'us', limit: 50, state: 'TX' },
    { criteria: 'most_capacity', served_on: '2026-11-29', results: ROWS.map(([city, state, m], i) => ({ rank: i + 1, city, state, total_mw: m })) });
  const QUEUE = ex(3, 'get_refined_queue', { state: 'TX' }, { count_total_matching: 1687, filters_applied: { iso: 'ERCOT', state: 'TX', min_mw: 0 },
    freshness_by_iso: { ERCOT: { source_as_of: '2026-10-31T00:00:00+00:00', source_as_of_basis: 'source_file_date' } }, results: [] });
  const exs = [RANK, FAC, QUEUE, TL(16796)];
  const a = buildCrossDomainAnswer({ intent: X04, intent_class: 'dc_power_place', place: { label: 'Texas', state: 'TX', iso: 'ERCOT' } }, exs, null);
  it('the lead is full before the gap, and the gap is in it', () => {
    const [body] = a.headline.split(' Not established:');
    expect(body.length).toBeGreaterThan(300 - 'Not established: Time to power for TX: none came back in this run'.length);
    expect(a.headline).toContain("Not established: Time to power for Texas: none came back in this run (none of this answer's figures is a time to power).");
    expect(grade(a, exs).checks.no_contradiction.status).toBe(PASS);
  });
});
