// bench-energy-x01-1129.test.mjs — forced bench 2026-11-29 05:55Z (dchub-backend run 46230490834), x01 paid
// `energy_side`: the lead "50 MW with power in under 24 months, US: Midland–Odessa, Texas (ERCOT, 9.6 mo; ...)" paired
// each finalist's months to power with no energy word, so no lead sentence read as the energy side. It now says
// "time to power", the metric those months are. Graded with the bench's own gradeAnswer (lib/engine-grade.mjs).
import { describe, it, expect } from 'vitest';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';
import { gradeAnswer, PASS } from '../lib/engine-grade.mjs';

const Q = 'Where in the US can I get 50 MW of data center capacity powered within 24 months, and what will power cost?';
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
// Mirrors the live paid read of 2026-11-29: time to power served, the 24-month cut applied, firm supply by state.
const CANVAS = { ok: true, max_months_applied: true, citation: { retrieved_at: '2026-11-29T05:55:00Z' }, shortlist: [
  { market: 'Midland–Odessa', state: 'TX', iso: 'ERCOT', verdict: 'BUILD', time_to_power_months: 9.6 },
  { market: 'Upper Peninsula', state: 'MI', iso: 'MISO', verdict: 'BUILD', time_to_power_months: 9.6 },
  { market: 'Williston', state: 'ND', iso: 'MISO', verdict: 'BUILD', time_to_power_months: 8.4 }] };
const tl = (st, mw) => ({ state: st, sources: { planned_generators: { vintage: '2026-09-30' } }, timeline: [{ year: 2026, cumulative_firm_signal_mw: mw, units: 5 }] });
const EXS = [ex(1, 'site_selection_canvas', { capacity_mw: 50, max_months: 24 }, CANVAS),
  ex(2, 'get_power_availability_timeline', { state: 'TX' }, tl('TX', 16796)),
  ex(2, 'get_power_availability_timeline', { state: 'MI' }, tl('MI', 910)),
  ex(2, 'get_power_availability_timeline', { state: 'ND' }, tl('ND', 240))];
const grade = (a) => gradeAnswer({ id: 'x01', set: 'xd', intent: Q, sides: ['dc', 'energy'], require_figure: false },
  { result: { content: [{ type: 'text', text: a.headline }], structuredContent: { _entity: 'plan_execution', executed: EXS, facts: a.facts } } });

describe('x01 paid: the time-to-power shortlist reads as the energy side', () => {
  const a = buildCrossDomainAnswer({ intent: Q, intent_class: 'capacity_grid', requested_mw: 50, deadline_months: 24 }, EXS, null);
  it('the lead names the metric its months are', () => {
    expect(a.headline).toMatch(/^50 MW, time to power under 24 months, US: Midland–Odessa, Texas \(ERCOT, 9\.6 mo/);
    expect(a.headline).not.toMatch(/with power in under/);
  });
  it('energy_side passes on the first sentence, which carries a finalist figure', () => {
    const c = grade(a).checks.energy_side;
    expect(c.status ?? c).toBe(PASS);
    expect(JSON.stringify(c)).toMatch(/time to power under 24 months, US: Midland/);
  });
  it('the lead still fits its 300 characters', () => {
    expect(a.headline.length).toBeLessThanOrEqual(300);
  });
});
