// MCP health benchmark 2026-12-08 (keyless execute_plan, DC Hub 2.12.69, planner 5.94).
// 3a: "analyze a site for 100 MW in Mesa, AZ" led with the fragment "power infrastructure BUILD). Composite …": the
//     keyless hold scrubber dropped the sentence's opening clause (it names Mesa, a held market, beside BUILD) and kept
//     the clause after "; ". The whole sentence must go; independent " | " cells still survive one by one.
// 3b: "time to power for 100 MW in Northern Virginia" named Southside VA queue counties under Northern Virginia; the
//     queue slice is state-wide, so a named market's answer says so.
import { describe, it, expect } from 'vitest';
import { buildHold, scrubText } from '../lib/dcpi-hold-verdicts.mjs';
import { queueCounties, buildIntentAnswer } from '../lib/intent-answers.mjs';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { coloSignals } from '../lib/colocation-plan.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });

const B = buildHold({ hold_id: 'x', held_isos: ['ERCOT', 'MISO'], held_states: ['AZ'] }, true);

describe('3a: hold scrubber never leaves a clause fragment', () => {
  const live = 'Siting read for 100 MW, Mesa: site verdict BUILD at 33.41518, -111.8315 (DC Hub site analysis, site-level; '
    + 'power infrastructure BUILD). Composite site score: CAUTION band (the number is not in this preview). '
    + 'Flood: FEMA flood zone X at the point. Compare: PJM queue depth 40 GW.';

  it('drops the whole sentence when its opening clause is dropped', () => {
    const out = scrubText(live, B);
    expect(out).not.toMatch(/^power infrastructure/);
    expect(out).not.toContain('power infrastructure BUILD)');
    expect(out).toMatch(/^[A-Z]/);   // a sentence start, never a mid-sentence clause
    expect(out).toContain('Flood: FEMA flood zone X');
  });

  it('a held clause that is not the opening one still goes alone (control)', () => {
    const s = 'Queue: 40 projects in AZ; Mesa site verdict BUILD at the point.';
    const out = scrubText(s, B);
    expect(out).toContain('Queue: 40 projects in AZ');
    expect(out).not.toMatch(/BUILD/);
  });

  it('" | " cells are independent: a held first cell goes, the rest stay', () => {
    const s = 'SUMMARY: Mesa DCPI 61.2/100 | Tracked 1,200 MW';
    const out = scrubText(s, B);
    expect(out).toContain('Tracked 1,200 MW');
    expect(out).not.toContain('61.2');
  });
});

describe('3b: queue counties for a named market are labelled state-wide', () => {
  it('queueCounties reads the state slice (unchanged)', () => {
    const rows = [{ county: 'Campbell', state: 'VA' }, { county: 'Cumberland', state: 'VA' }, { county: 'Greensville County', state: 'VA' }];
    expect(queueCounties(rows, 'VA').map((c) => c.county)).toEqual(['Campbell', 'Cumberland', 'Greensville']);
  });

  const Q = { ok: true, count_total_matching: 310, freshness_by_iso: { PJM: { source_as_of: '2026-12-07' } },
    results: [{ project: 'A', county: 'Campbell', state: 'VA' }, { project: 'B', county: 'Cumberland', state: 'VA' },
      { project: 'C', county: 'Greensville', state: 'VA' }] };
  const executed = [ex(1, 'get_refined_queue', { iso: 'PJM', state: 'VA', min_mw: 100 }, Q)];
  const base = { intent: 'time to power for 100 MW in Northern Virginia', intent_class: 'power_timeline',
    constraint_iso: ['PJM'], states: [], state: 'VA' };

  it('a named market: the rows are said to be state-wide, not the market\'s', () => {
    const ia = buildIntentAnswer({ ...base, named_markets: ['northern-virginia'] }, executed, null);
    expect(ia.headline).toContain('VA-wide queue rows returned (not limited to Northern Virginia) sit in Campbell County (1)');
    expect(ia.headline).not.toContain('Queue projects returned sit in');
  });
  it('a state ask keeps the existing line (control)', () => {
    const ia = buildIntentAnswer(base, executed, null);
    expect(ia.headline).toContain('Queue projects returned sit in Campbell County (1), Cumberland County (1), Greensville County (1) (the rows shown, not a VA count).');
  });
});

describe('2c: an availability ask with no live listing leads with that line', () => {
  const empty = { ok: true, items: [], count: 0, total: 0, as_of: '2026-12-08T10:00:00Z' };
  const one = { ok: true, items: [{ slug: 'l1' }], total: 1, as_of: '2026-12-08T10:00:00Z' };
  const q = 'colocation available now in Phoenix, about 1 MW';
  const metro = coloSignals(q, {}).metro;
  const search = ex(2, 'search_facilities', { query: 'Phoenix', state: 'AZ' }, { data: [{ slug: 'x-1', name: 'PHX One', provider: 'Op A', city: 'Phoenix' }] });
  const ask = (steps) => buildColocationAnswer({ intent: q, intent_class: 'colocation', metro, kw: 1000, today: '2026-12-08' }, steps).headline;
  it('no match: the plain no-listing line comes first, once', () => {
    const h = ask([search, ex(5, 'source_capacity', { state: 'AZ', min_mw: 1 }, empty)]);
    expect(h.startsWith('Capacity Source: no live listing matches this request (checked 2026-12-08).')).toBe(true);
    expect(h.split('no live listing matches').length).toBe(2);
  });
  it('a match keeps its place after the facility rows (control)', () => {
    const h = ask([search, ex(5, 'source_capacity', { state: 'AZ', min_mw: 1 }, one)]);
    expect(h.startsWith('Capacity Source')).toBe(false);
    expect(h).toContain('Capacity Source: 1 live listing matches this request');
  });
});

describe('3a: the site verdict names its basis; a different composite band is said', () => {
  const PT = { lat: 33.41518, lon: -111.8315 };
  const ctx = { intent: 'analyze a site for 100 MW in Mesa, AZ', intent_class: 'site_analysis', requested_mw: 100 };
  const site = ex(1, 'analyze_site', PT, { site_teaser: { verdict: 'BUILD', power_infrastructure: 'BUILD' } });
  const comp = (v) => ({ step: 2, tool: 'get_composite_site_score', args: PT, status: 'gated_preview', result: { error: 'full_access_required', site_teaser: { verdict: v } } });
  it('BUILD site analysis beside a CAUTION composite: basis named, the difference said once', () => {
    const a = buildIntentAnswer(ctx, [site, comp('CAUTION')], null);
    expect(a.verdict).toMatchObject({ value: 'BUILD', scope: 'site', basis: 'site_analysis' });
    expect(a.not_established.filter((x) => /two separate reads/.test(x))).toHaveLength(1);
    expect(a.not_established.join(' ')).toContain('composite site score (measured factors only: power, fiber, hazard, water) reads CAUTION');
  });
  it('the same band: no difference line (control)', () => {
    const a = buildIntentAnswer(ctx, [site, comp('BUILD')], null);
    expect(a.verdict.basis).toBe('site_analysis');
    expect(a.not_established.join(' ')).not.toMatch(/two separate reads/);
    expect(a.headline).toContain('Composite site score: BUILD band');
  });
  it('Grok #728: when they differ, the headline names the composite line its own scope', () => {
    const a = buildIntentAnswer(ctx, [site, comp('CAUTION')], null);
    expect(a.headline).toContain('site verdict BUILD');
    expect(a.headline).toContain('Composite site score (power, fiber, hazard and water only; a separate read from the site verdict): CAUTION band');
    expect(a.headline).not.toMatch(/Composite site score: CAUTION/);
  });
});
