// item6-ikl-1128.test.mjs — Grok stay-ahead pack 2026-11-28, item 6 (execute_plan mis-routes), parts i, k and l.
// Fixtures are trimmed live step results (QA-marked reads of https://dchub.cloud/mcp, 2026-11-28).
//   i: a policy / tariff changes ask reads semantic_search and leads with the newest dated policy items for the place.
//   k: "What colocation is available right now in Atlanta?" leads with the facilities, then "no live availability feed",
//      then the verdict.
//   l: a flood / water / climate plan at a point leads with one dated, sourced figure per hazard step, and a plan that
//      ran at a point never says "no geography bound".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildHazardAnswer, disasterFact, waterFact, climateFact } from '../lib/hazard-answer.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { buildColocationAnswer, NO_AVAILABILITY_FEED, availabilityAsked } from '../lib/colocation-answer.mjs';
import { buildPolicyChangesAnswer, policyItems, isPolicyTitle } from '../lib/policy-changes-answer.mjs';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { _planQuery, _planPolicyQuery, _planSlugWords } from '../server.mjs';

const FX = JSON.parse(readFileSync(new URL('./fixtures/item6-ikl-live-1128.json', import.meta.url), 'utf8'));
const L_Q = 'Flood, water and climate risk for a data center site at 39.04, -77.49';
const I_Q = 'What changed recently in grid policy and tariffs for large loads in Northern Virginia?';
const K_Q = 'What colocation is available right now in Atlanta?';

describe('6l: one dated, sourced figure per hazard step', () => {
  it('keyless: flood zone, drought category and cooling degree-days lead, in that order, each with source and date', () => {
    const a = buildHazardAnswer({ intent_class: 'water_climate' }, FX.l_keyless, null);
    expect(a).toBeTruthy();
    expect(a.headline.startsWith('Site at 39.04, -77.49: Flood: FEMA flood zone X at the point')).toBe(true);
    expect(a.headline).toMatch(/FEMA National Flood Hazard Layer, panel 51107C0261E, effective 2017-02-17\)/);
    expect(a.headline).toMatch(/Water: VA: dominant category Severe \(D2\) \(US Drought Monitor, state-level, week of 2026-11-24\)/);
    expect(a.headline).toMatch(/Climate: 1,586 cooling degree-days a year.*NOAA, WASHINGTON DULLES INTL AP 12\.3 km away, 2024 data\)/);
    const order = ['Flood:', 'Water:', 'Climate:'].map((w) => a.headline.indexOf(w));
    expect(order).toEqual([...order].sort((x, y) => x - y));
    // Grok recheck 2026-12-09 (b1): the county NRI rating follows the point flood zone when both are served.
    expect(a.facts.map((f) => f.tool)).toEqual(['get_disaster_risk', 'get_disaster_risk', 'get_water_risk', 'get_climate_intel']);
    expect(a.facts.map((f) => f.hazard)).toEqual(['flood', 'natural_hazards', 'water', 'climate']);
    expect(a.not_established).toEqual([]);
  });
  it('keyed: the served drought share (D1 or worse) rides beside the category', () => {
    const a = buildHazardAnswer({ intent_class: 'water_climate' }, FX.l_keyed, null);
    expect(a.headline).toMatch(/Water: 67\.2% of VA in drought \(D1 or worse\), dominant category Severe \(D2\)/);
  });
  it('a withheld (null) drought share is never read as a figure', () => {
    const w = FX.l_keyless.find((e) => e.tool === 'get_water_risk').result;
    expect(w.latest_week.d1_pct).toBeNull();
    expect(waterFact(w).text).not.toMatch(/%/);
  });
  it('fallbacks: county NRI rating when no point flood zone; seismic class when no climate normals; null when nothing', () => {
    const d = FX.l_keyless.find((e) => e.tool === 'get_disaster_risk').result;
    const noZone = { ...d, flood_zone_at_point: { status: 'unavailable' } };
    expect(disasterFact(noZone).text).toMatch(/Loudoun County, Virginia rates Relatively Low on the FEMA National Risk Index/);
    const c = FX.l_keyless.find((e) => e.tool === 'get_climate_intel').result;
    expect(climateFact({ seismic_hazard_usgs: c.seismic_hazard_usgs }).text).toMatch(/^Seismic: low \(peak ground acceleration 0\.07g/);
    expect(disasterFact({})).toBeNull();
    expect(waterFact({ latest_week: {} })).toBeNull();
    expect(climateFact({})).toBeNull();
  });
  it('another class gets no hazard answer; a hazard step with no figure is named in not_established', () => {
    expect(buildHazardAnswer({ intent_class: 'site_analysis' }, FX.l_keyless, null)).toBeNull();
    const ex = FX.l_keyless.map((e) => (e.tool === 'get_climate_intel' ? { ...e, result: {} } : e));
    const a = buildHazardAnswer({ intent_class: 'water_climate' }, ex, null);
    expect(a.headline).not.toMatch(/Climate:/);
    expect(a.not_established.join(' ')).toMatch(/get_climate_intel returned no figure/);
  });
  it('the step fact reader serves the same lines (the generic lead no longer says "no figure ... could be summarised")', () => {
    const w = FX.l_keyless.find((e) => e.tool === 'get_water_risk');
    expect(factsFromStep('get_water_risk', w.result, w.args)[0].text).toMatch(/^Water: /);
  });
  it('a plan that ran at a point is bound to the point, never "no geography bound"', () => {
    const ex = [{ step: 1, tool: 'get_grid_intelligence', status: 'executed', args: { lat: 39.04, lon: -77.49 },
      result: { avg_time_to_power_months: 40 } }];
    const a = buildIntentAnswer({ intent: 'how soon can 100 MW get power at 39.04, -77.49', intent_class: 'grid_headroom',
      constraint_iso: [] }, ex, null);
    expect(a).toBeTruthy();
    expect(a.geography).toBe('site at 39.04, -77.49');
    expect(JSON.stringify(a)).not.toMatch(/no geography bound/);
  });
});

describe('6k: an availability ask leads with the facilities, then the no-feed line, then the verdict', () => {
  const metro = { label: 'Atlanta', dcpi_slug: 'atlanta', query: 'Atlanta' };
  it('a keyed read with a total still names no facility count in the lead', () => {
    const ex = FX.k_keyless.map((e) => (e.tool === 'search_facilities' ? { ...e, result: { ...e.result, total_matching: 64 } } : e));
    const a = buildColocationAnswer({ intent: K_Q, intent_class: 'colocation', metro, metros: [] }, ex, null);
    expect(a.headline.startsWith('Facilities on record for "Atlanta":')).toBe(true);
    expect(a.headline).not.toMatch(/\b64\b|\d[\d,]* facilit/i);
  });
  it('order: facility list, "DC Hub has no live availability feed", DCPI verdict; no price field', () => {
    const a = buildColocationAnswer({ intent: K_Q, intent_class: 'colocation', metro, metros: [] }, FX.k_keyless, null);
    const h = a.headline;
    expect(h.startsWith('Facilities on record for "Atlanta": Flexential Atlanta - Alpharetta Data Center')).toBe(true);
    const iList = h.indexOf('Facilities on record');
    const iFeed = h.indexOf('DC Hub has no live availability feed');
    const iVerdict = h.indexOf('Data Center Power Index (DCPI) for Atlanta: AVOID');
    expect(iList).toBe(0);
    expect(iFeed).toBeGreaterThan(iList);
    expect(iVerdict).toBeGreaterThan(iFeed);
    expect(a.availability_ask).toBe(true);
    expect(a.not_established).toContain(NO_AVAILABILITY_FEED);
    expect(h).not.toMatch(/\$|per kW|price|pricing|\/kW/i);
    expect(h).not.toMatch(/\d[\d,]* facilit/i);   // no facility count in the lead (owner rule)
  });
  it('a plain colocation ask (no availability word) keeps the verdict first', () => {
    const a = buildColocationAnswer({ intent: 'Colocation options in Atlanta', intent_class: 'colocation', metro, metros: [] }, FX.k_keyless, null);
    expect(a.headline.startsWith('Data Center Power Index (DCPI) for Atlanta')).toBe(true);
    expect(a.availability_ask).toBeUndefined();
  });
  it('availability words', () => {
    for (const q of [K_Q, 'colocation availability in Dallas', 'open space for 500 kW in Phoenix', 'any vacancy in Chicago colo']) expect(availabilityAsked(q)).toBe(true);
    for (const q of ['Colocation options in Atlanta', 'colocation providers in Dallas']) expect(availabilityAsked(q)).toBe(false);
  });
  it('the planner still routes the Atlanta ask to colocation', () => {
    expect(_planQuery(K_Q, {}).intent_class).toBe('colocation');
  });
});

describe('6i: a policy / tariff changes ask reads dated policy items for the place', () => {
  it('plans semantic_search with the state-named policy query in place of the saved-sites delta', () => {
    const p = _planQuery(I_Q, {});
    expect(p.intent_class).toBe('changes_delta');
    const tools = p.recommended_sequence.map((s) => s.tool);
    expect(tools).toContain('semantic_search');
    expect(tools).not.toContain('list_saved_sites');
    const si = p.recommended_sequence.find((s) => s.tool === 'semantic_search');
    expect(si.args_hint.q).toBe('data center large load tariff policy Virginia');
  });
  it('a changes ask with no policy word is unchanged (saved-sites delta, no corpus read)', () => {
    const p = _planQuery('What changed in PJM this week', {});
    const tools = p.recommended_sequence.map((s) => s.tool);
    expect(tools).toContain('list_saved_sites');
    expect(tools).not.toContain('semantic_search');
  });
  it('the query helpers', () => {
    expect(_planSlugWords('northern-virginia')).toBe('Northern Virginia');
    expect(_planSlugWords('Northern Virginia')).toBe('Northern Virginia');
    expect(_planPolicyQuery('tariffs for data centers in Texas', { query: 'Texas' })).toBe('data center tariff Texas');
  });
  it('leads with the 3 newest dated, sourced policy items that name the place; market news and other states are left out', () => {
    const ex = [{ step: 2, tool: 'semantic_search', status: 'executed', result: FX.i_search_keyed }];
    const a = buildPolicyChangesAnswer({ intent_class: 'changes_delta', place_label: 'Northern Virginia', state: 'VA', state_name: 'Virginia' }, ex, null);
    expect(a.headline).toBe('Newest policy and tariff items for Northern Virginia (Virginia-wide items included) in DC Hub\'s corpus: '
      + '(1) "Virginia data center deals face transparency tests" (WDBJ7, 2026-11-24); '
      + '(2) "Virginia data center tax break returns 22 cents per $1" (Potomac Local News, 2026-11-11); '
      + '(3) "Virginia’s New Data Center Bargain: Power, Permits and the Right to Build" (Data Center Frontier, 2026-10-14).');
    expect(a.facts).toHaveLength(3);
    for (const f of a.facts) { expect(f.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(f.url).toMatch(/^https:\/\//); }
    expect(a.headline).not.toMatch(/Pacific Power|Sacramento|Demand for data center land/);
  });
  it('market news that names the place is not a policy item, even when it is the newest', () => {
    const rows = { results: [
      { cite: { title: 'Demand for data center land remains high in Virginia', source: 'Virginia Business', published_at: '2026-11-27' } },
      { cite: { title: 'Virginia SCC approves large-load tariff', source: 'Utility Dive', published_at: '2026-11-20' } }] };
    const a = buildPolicyChangesAnswer({ intent_class: 'changes_delta', place_label: 'Virginia', state: 'VA' },
      [{ step: 2, tool: 'semantic_search', status: 'executed', result: rows }], null);
    expect(a.facts.map((f) => f.text)).toEqual(['"Virginia SCC approves large-load tariff" (Utility Dive, 2026-11-20).']);
  });
  it('undated or unsourced rows are not items; no matching item is said plainly', () => {
    expect(policyItems({ results: [{ cite: { title: 'x tariff', source: 'S' } }, { title: 'y', as_of: '2026-01-01' }] })).toEqual([]);
    const a = buildPolicyChangesAnswer({ intent_class: 'changes_delta', place_label: 'Ohio', state: 'OH' },
      [{ step: 2, tool: 'semantic_search', status: 'executed', result: FX.i_search_keyed }], null);
    expect(a.headline).toMatch(/^No dated policy or tariff item naming Ohio came back/);
    expect(isPolicyTitle('Demand for data center land remains high in Virginia')).toBe(false);
    expect(isPolicyTitle('Pacific Power Data Center Tariff Requires New Large Facilities')).toBe(true);
  });
  it('no corpus step, or another class: no policy answer', () => {
    expect(buildPolicyChangesAnswer({ intent_class: 'changes_delta', place_label: 'X' }, [{ tool: 'get_changes', status: 'executed', result: {} }], null)).toBeNull();
    expect(buildPolicyChangesAnswer({ intent_class: 'colocation', place_label: 'X' }, [{ tool: 'search_intelligence', status: 'executed', result: FX.i_search_keyed }], null)).toBeNull();
  });
});
