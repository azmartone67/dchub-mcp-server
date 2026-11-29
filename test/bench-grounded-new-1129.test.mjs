// bench-grounded-new-1129.test.mjs — forced bench 2026-11-29 05:54Z (dchub-backend run 46230490834): three `grounded`
// reds the merged bench fixes surfaced. Graded the way lib/engine-grade.mjs grades: every lead figure of 10 or more
// (figuresIn) must be in some facts[] text.
//   * x01 anon / x04 anon: "State firm-supply MW (EIA-860M) withheld ..." — the grader reads "860" in the form name as a
//     figure, and the withheld line had no fact behind it;
//   * c04 paid: the facility-pair line says "517 fiber carriers on record" with no fact.
import { describe, it, expect } from 'vitest';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { figuresIn } from '../lib/engine-grade.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
// As the grader: figures the question itself states (50 MW, 24 months) are not checked.
const ungrounded = (headline, facts, intent = '') => {
  const asked = new Set(figuresIn(intent).map((x) => x.v));
  const have = new Set(facts.flatMap((f) => figuresIn(`${f.text || ''} ${f.entity || ''}`).map((x) => x.v)));
  return figuresIn(headline).filter((f) => !asked.has(f.v) && (f.v >= 10 || f.raw.includes('.')) && !have.has(f.v)).map((f) => f.raw);
};
// A preview timeline: units on record, MW held back (lib/cross-domain-answer.mjs timelineMwWithheld).
const tlHeld = (st) => ({ state: st, timeline: [{ year: 2026, cumulative_firm_signal_mw: null, under_construction_mw: null, units: 11 }] });

describe('x01 anon: the capacity_grid shortlist with firm supply withheld', () => {
  const Q = 'Where in the US can I get 50 MW of data center capacity powered within 24 months, and what will power cost?';
  const CANVAS = { shortlist: [
    { market: 'Midland–Odessa', state: 'TX', iso: 'ERCOT', verdict: 'BUILD', _time_to_power_months_withheld: true },
    { market: 'Upper Peninsula', state: 'MI', iso: 'MISO', verdict: 'BUILD', _time_to_power_months_withheld: true }], citation: { retrieved_at: '2026-11-28T17:00:00Z' } };
  const q = (iso, gw, d) => ({ ok: true, tool: 'get_interconnection_queue', iso, taste: { headline: { name: 'queued_generation_gw', value: gw, unit: 'GW', as_of: d } } });
  const exs = [ex(1, 'site_selection_canvas', { capacity_mw: 50, max_months: 24 }, CANVAS),
    ex(2, 'get_interconnection_queue', { iso: 'ERCOT' }, q('ERCOT', 461.4, '2026-10-31')),
    ex(3, 'get_power_availability_timeline', { state: 'TX' }, tlHeld('TX')), ex(3, 'get_power_availability_timeline', { state: 'MI' }, tlHeld('MI'))];
  const a = buildCrossDomainAnswer({ intent: Q, intent_class: 'capacity_grid', requested_mw: 50, deadline_months: 24 }, exs, null);
  it('the withheld line names EIA-860M, and a fact says the same', () => {
    expect(a.headline).toContain('State firm-supply MW (EIA-860M) withheld at this access level.');
    const f = a.facts.find((x) => /EIA-860M/.test(x.text));
    expect(f && f.text).toBe('State firm-supply MW by year (EIA-860M) is withheld at this access level for the shortlisted states.');
    expect(f.withheld).toBe(true);
  });
  it('every lead figure is grounded (860 included)', () => {
    expect(ungrounded(a.headline, a.facts, Q)).toEqual([]);
  });
  it('firm supply served: no withheld fact', () => {
    const tl = (st, mw) => ({ state: st, sources: { planned_generators: { vintage: '2026-09-30' } }, timeline: [{ year: 2026, cumulative_firm_signal_mw: mw, units: 5 }] });
    const b = buildCrossDomainAnswer({ intent: Q, intent_class: 'capacity_grid', requested_mw: 50, deadline_months: 24 },
      [...exs.slice(0, 2), ex(3, 'get_power_availability_timeline', { state: 'TX' }, tl('TX', 16796))], null);
    expect(b.facts.some((x) => x.withheld && /EIA-860M/.test(x.text))).toBe(false);
  });
});

describe('x04 anon: the dc_power_place answer with firm supply withheld', () => {
  const X04 = 'How soon can a 100 MW load get power in ERCOT, and which Texas metros already have the most data center capacity?';
  const exs = [
    ex(1, 'search_facilities', { state: 'TX', min_capacity_mw: 100, limit: 10 }, { total: 78, results: [{ name: 'Yondr Lancaster TX Campus', city: 'Lancaster', state: 'TX' }] }),
    ex(2, 'get_power_availability_timeline', { state: 'TX', mw: 100 }, tlHeld('TX'))];
  const a = buildCrossDomainAnswer({ intent: X04, intent_class: 'dc_power_place', place: { state: 'TX' } }, exs, null);
  it('the withheld firm-supply line is a fact', () => {
    expect(a.headline).toContain('TX firm-supply MW (EIA-860M) withheld at this access level');
    expect(a.facts.map((f) => f.text)).toContain("TX's EIA-860M firm-supply MW by year is withheld at this access level.");
  });
  it('every lead figure is grounded (860 included)', () => {
    expect(ungrounded(a.headline, a.facts, X04)).toEqual([]);
  });
});

describe('c04 paid: a facility pair says each side\'s carrier count as a fact', () => {
  const Q = 'Compare Equinix DC11 in Ashburn and CyrusOne Sterling for a 1 MW deployment';
  const exs = [
    ex(1, 'search_facilities', { query: 'Equinix DC11' }, { results: [{ slug: 'equinix-dc11', name: 'Equinix Ashburn DC11', city: 'Ashburn', state: 'VA', as_of: '2026-03-30' }] }),
    ex(1, 'search_facilities', { query: 'CyrusOne Sterling' }, { results: [{ slug: 'cyrusone-sterling', name: 'CyrusOne Sterling', city: 'Sterling', state: 'VA', as_of: '2026-11-28' }] }),
    ex(2, 'get_facility', { slug: 'equinix-dc11' }, { data: { name: 'Equinix Ashburn DC11', operator: 'Equinix', city: 'Ashburn', state: 'VA', status: 'Operational', fiber_carrier_count: 517 } }),
    ex(2, 'get_facility', { slug: 'cyrusone-sterling' }, { data: { name: 'CyrusOne Sterling', operator: 'CyrusOne', city: 'Sterling', state: 'VA', status: 'Operational', fiber_carrier_count: 2 } })];
  const a = buildColocationAnswer({ intent: Q, intent_class: 'colocation', pair: { a: 'Equinix DC11', b: 'CyrusOne Sterling' } }, exs, null);
  it('the pair line quotes 517 and a dated fact carries it', () => {
    expect(a.headline).toContain('517 fiber carriers on record');
    expect(a.facts.map((f) => f.text)).toContain('Equinix Ashburn DC11: 517 fiber carriers on record (DC Hub facility record, as of 2026-03-30).');
    expect(a.facts.find((f) => /517/.test(f.text)).as_of).toBe('2026-03-30');
  });
  it('every lead figure is grounded', () => {
    expect(ungrounded(a.headline, a.facts, Q)).toEqual([]);
  });
  it('a side with no carrier count gets no carrier fact', () => {
    const one = exs.map((e) => (e.tool === 'get_facility' && e.args.slug === 'cyrusone-sterling' ? { ...e, result: { data: { ...e.result.data, fiber_carrier_count: null } } } : e));
    const b = buildColocationAnswer({ intent: Q, intent_class: 'colocation', pair: { a: 'Equinix DC11', b: 'CyrusOne Sterling' } }, one, null);
    expect(b.facts.map((f) => f.entity)).toEqual(['Equinix Ashburn DC11']);
    expect(JSON.stringify(b.facts)).not.toMatch(/null|undefined/);
  });
  it('no carrier count on either side: no facts key', () => {
    const bare = exs.map((e) => (e.tool === 'get_facility' ? { ...e, result: { data: { ...e.result.data, fiber_carrier_count: null } } } : e));
    expect(buildColocationAnswer({ intent: Q, intent_class: 'colocation', pair: { a: 'Equinix DC11', b: 'CyrusOne Sterling' } }, bare, null).facts).toBeUndefined();
  });
});
