// Grok 2026-12-09 keyless recheck of mcp!113: the seven items still failing. One block per item; each fails without
// its fix (verified by reverting the fix and re-running, see the lane MR comment).
import { describe, it, expect, afterEach } from 'vitest';
import { searchTwinDedupe } from '../lib/facility-names.mjs';
import { alignQueueLines } from '../lib/cross-domain-answer.mjs';
import { compactPlanObject } from '../lib/plan-compact.mjs';
import { factsFromExecuted } from '../lib/plan-step-facts.mjs';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { buildHazardAnswer, disasterFacts } from '../lib/hazard-answer.mjs';
import { hazardFactDates } from '../lib/plan-fact-header.mjs';
import { withMatchedAddress } from '../lib/site-scope-guide.mjs';

const KILLS = ['DCHUB_SEARCH_TWIN_DEDUPE', 'DCHUB_QUEUE_DATE_ONE_LINE', 'DCHUB_FACT_SAME_BODY', 'DCHUB_LEAD_CARRIER_WITHHELD',
  'DCHUB_HAZARD_NRI_BESIDE_FLOOD', 'DCHUB_SITING_MATCHED_ADDRESS'];
const saved = Object.fromEntries(KILLS.map((k) => [k, process.env[k]]));
afterEach(() => { for (const k of KILLS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });

describe('NEW 1a: search_facilities query "Equinix DA11" lists one row per building', () => {
  // The live keyless rows of 2026-12-09 (slugs shortened to their tails).
  const live = { count: 3, total_matching: 3, data: [
    { name: 'Equinix DA11 Dallas', slug: 'equinix-equinix-da11-dallas-9f6f3154', city: 'Dallas', provider: 'Equinix' },
    { name: 'Equinix DA11 - Dallas', slug: 'equinix-equinix-da11-dallas-9f840cdb', city: 'Dallas', provider: 'Equinix' },
    { name: 'Equinix Hampton xScale Campus', slug: 'equinix-equinix-hampton-xscale-campus-817a7302', city: 'Hampton', provider: 'Equinix' }] };
  it('the twin page drops, the keeper stays first, count follows', () => {
    const o = searchTwinDedupe(live, {});
    expect(o.data.map((r) => r.slug.slice(-8))).toEqual(['9f6f3154', '817a7302']);
    expect(o.twin_rows_merged).toBe(1);
    expect(o.count).toBe(2);
    expect(o.total_matching).toBe(3);   // the backend's own total is left as served
  });
  it('a shared twin keeper merges; two generic names in one city both stay', () => {
    const o = searchTwinDedupe({ data: [{ name: 'A', slug: 'k' }, { name: 'B', slug: 'x', canonical_slug: 'k' },
      { name: 'Data Center', city: 'Reno', slug: 'r1' }, { name: 'Data Center', city: 'Reno', slug: 'r2' }] }, {});
    expect(o.data.map((r) => r.slug)).toEqual(['k', 'r1', 'r2']);
  });
  it('keyed rows (canonical_slug = own slug, as /mcp/claude and /mcp/chatgpt serve them) merge and keep the 18 MW', () => {
    const keyed = { count: 2, data: [
      { name: 'Equinix DA11 Dallas', slug: 'eq-da11-9f6f3154', canonical_slug: 'eq-da11-9f6f3154', city: 'Dallas', power_mw: null, address: null },
      { name: 'Equinix DA11 - Dallas', slug: 'eq-da11-9f840cdb', canonical_slug: 'eq-da11-9f840cdb', city: 'Dallas', power_mw: 18, address: null }] };
    const o = searchTwinDedupe(keyed, {});
    expect(o.data.map((r) => r.slug)).toEqual(['eq-da11-9f6f3154']);
    expect(o.data[0].power_mw).toBe(18);           // the twin fills the keeper's empty field
    expect(o.data[0].name).toBe('Equinix DA11 Dallas');   // never overwrites a filled one
    expect(keyed.data[0].power_mw).toBe(null);     // the input is not mutated
    expect(o.twin_rows_merged).toBe(1);
    // two generic keyed rows in one city, each its own canonical, still both stay
    const gen = { data: [{ name: 'Data Center', city: 'Reno', slug: 'r1', canonical_slug: 'r1' },
      { name: 'Data Center', city: 'Reno', slug: 'r2', canonical_slug: 'r2' }] };
    expect(searchTwinDedupe(gen, {})).toBe(gen);
  });
  it('nothing to merge returns the same object; kill switch DCHUB_SEARCH_TWIN_DEDUPE=0', () => {
    const one = { data: [live.data[0]] };
    expect(searchTwinDedupe(one, {})).toBe(one);
    expect(searchTwinDedupe(live, { DCHUB_SEARCH_TWIN_DEDUPE: '0' })).toBe(live);
  });
});

describe('item 8: xd-b says the 312 VA requests once, under the queue file\'s date', () => {
  const run = () => {
    const facts = [
      { tool: 'get_refined_queue', text: 'PJM interconnection queue, VA slice: 312 active generation requests (PJM queue file, collected 2026-12-08; a request count, not MW or headroom).' },
      { tool: 'get_power_availability_timeline', as_of: '2026-12-07', text: 'VA: 312 active generation requests located in the state (PJM queue rows) (DC Hub derived from ISO queues, as of 2026-12-07; congestion context, not a time to power).' }];
    const evidence = ['Northern Virginia: 448 facilities tracked.', facts[1].text, 'VA retail rate.'];
    alignQueueLines(facts, evidence);
    for (const f of facts) if (!evidence.includes(f.text)) evidence.push(f.text);   // the composer's append loop
    return evidence;
  };
  it('one derived line, the collected 2026-12-08 copy, in the old line\'s place', () => {
    const ev = run();
    const lines = ev.filter((e) => /312 active generation requests located/.test(e));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('collected 2026-12-08');
    expect(ev[1]).toBe(lines[0]);
  });
  it('kill switch DCHUB_QUEUE_DATE_ONE_LINE=0 keeps both, as before', () => {
    process.env.DCHUB_QUEUE_DATE_ONE_LINE = '0';
    expect(run().filter((e) => /312 active generation requests located/.test(e))).toHaveLength(2);
  });
});

describe('item 7: xd-b facts[] does not restate the headline market\'s count as "Ashburn"', () => {
  const body = '448 facilities tracked (DC Hub market data, as of 2026-12-09).';
  const plan = () => ({ _entity: 'plan_execution', intent: 'q',
    intent_answer: { kind: 'cross_domain', headline: 'h', facts: [{ tool: 'get_market_intel', entity: 'Northern Virginia', as_of: '2026-12-09', text: `Northern Virginia: ${body}` }] },
    executed: [{ step: 1, tool: 'get_market_intel', args: { market: 'ashburn' }, status: 'executed',
      result: { market: { name: 'Ashburn' }, market_name: 'Ashburn', stats: { facility_count: 448 }, as_of: '2026-12-09' } }] });
  const said = (o) => (o.facts || []).map((f) => f.text).join('\n');
  it('the step fact under the record name is dropped when it says the same thing', () => {
    // The raw step fact must exist for the test to mean anything.
    expect(factsFromExecuted(plan().executed).some((f) => /^Ashburn: /.test(f.text))).toBe(true);
    const o = compactPlanObject(plan());
    expect(said(o)).toMatch(/^Northern Virginia: 448/m);
    expect(said(o)).not.toMatch(/^Ashburn: /m);
  });
  it('kill switch DCHUB_FACT_SAME_BODY=0 keeps it', () => {
    process.env.DCHUB_FACT_SAME_BODY = '0';
    expect(said(compactPlanObject(plan()))).toMatch(/^Ashburn: /m);
  });
});

describe('item 9: Q-f / fb-a / fb-c leads say the carrier name is withheld', () => {
  // The answer reads the step's FULL payload, which carries no gate marks; the gated result (e.result) does.
  const step = (full, extra = {}) => {
    const e = { step: 1, tool: 'get_fiber_readiness', args: { lat: 39.04, lon: -77.49 }, status: 'executed', ms: 5,
      depth: 'preview', result: { ...full, _top_carriers_withheld: true }, ...extra };
    return [e, new Map([[e, full]])];
  };
  const full = { near_net_bucket: 'near-net', nearest_carrier_km: 0.48 };
  it('fb-c: the lead says withheld, not "not named in this read"', () => {
    const [e, m] = step(full);
    const a = buildIntentAnswer({ intent: 'Is 39.04,-77.49 on-net or near-net for fiber?', intent_class: 'fiber', point_given: true }, [e], m);
    expect(a.headline).toMatch(/nearest carrier 0\.48 km, carrier name withheld at this access level/);
    expect(a.headline).not.toMatch(/not named in this read/);
  });
  it('fb-a / Q-f: a preview step with no marks at all still says withheld (provenance.preview names it)', () => {
    const e = { step: 1, tool: 'get_fiber_readiness', args: { lat: 41.85, lon: -87.62 }, status: 'executed', depth: 'preview',
      result: { near_net_bucket: 'on-net', nearest_carrier_km: 0.05, provenance: { preview: { withheld_fields: ['top_carriers'] } } } };
    const m = new Map([[e, { near_net_bucket: 'on-net', nearest_carrier_km: 0.05 }]]);
    expect(factsFromExecuted([e], m)[0].text).toMatch(/0\.05 km, carrier name withheld at this access level/);
    const bare = { ...e, result: undefined };
    expect(factsFromExecuted([bare], new Map([[bare, { near_net_bucket: 'on-net', nearest_carrier_km: 0.05 }]]))[0].text)
      .toMatch(/carrier name withheld at this access level/);
  });
  it('a full read that served no carrier still says "not named in this read"', () => {
    const e = { step: 1, tool: 'get_fiber_readiness', args: { lat: 39.04, lon: -77.49 }, status: 'executed', result: full };
    expect(factsFromExecuted([e], null)[0].text).toMatch(/carrier not named in this read/);
  });
  it('kill switch DCHUB_LEAD_CARRIER_WITHHELD=0 restores the old lead', () => {
    process.env.DCHUB_LEAD_CARRIER_WITHHELD = '0';
    const [e, m] = step(full);
    expect(factsFromExecuted([e], m)[0].text).toMatch(/carrier not named in this read/);
  });
});

describe('h2h b1: the hazard answer keeps the Loudoun NRI line beside the FEMA point flood zone', () => {
  // The live keyless get_disaster_risk shape of 2026-12-09 at 21715 Filigree Ct.
  const dr = { flood_zone_at_point: { zone: 'X', zone_subtype: 'AREA OF MINIMAL FLOOD HAZARD', special_flood_hazard_area: false,
    firm_panel: '51107C0265E', panel_effective_date: '2017-02-17', status: 'measured' },
  disaster_risk: { rating: 'Relatively Low' }, location: { county: 'Loudoun', state: 'Virginia' }, meta: { timestamp: '2026-12-09T07:18:36' } };
  const water = { state: 'VA', dominant_severity: 'Moderate (D1)', latest_week: { date: '2026-12-01' } };
  const steps = () => [
    { step: 1, tool: 'get_water_risk', args: { lat: 39.01649, lon: -77.45908 }, status: 'executed', result: water },
    { step: 2, tool: 'get_disaster_risk', args: { lat: 39.01649, lon: -77.45908 }, status: 'executed', result: dr }];
  it('flood first, then the county rating; AS_OF is the newest read, not the 12-01 drought week', () => {
    const a = buildHazardAnswer({ intent_class: 'water_climate' }, steps(), null);
    expect(a.headline).toMatch(/Flood: FEMA flood zone X .*Natural hazards: Loudoun County, Virginia rates Relatively Low on the FEMA National Risk Index/);
    expect(hazardFactDates({ intent_answer: a }).newest).toBe('2026-12-09');
  });
  it('the step fact carries both too; kill switch DCHUB_HAZARD_NRI_BESIDE_FLOOD=0 gives the flood fact alone', () => {
    expect(disasterFacts(dr).map((f) => f.hazard)).toEqual(['flood', 'natural_hazards']);
    process.env.DCHUB_HAZARD_NRI_BESIDE_FLOOD = '0';
    expect(disasterFacts(dr).map((f) => f.hazard)).toEqual(['flood']);
  });
  it('no point flood zone: the NRI line alone, as on 12-08', () => {
    expect(disasterFacts({ ...dr, flood_zone_at_point: { status: 'unavailable' } }).map((f) => f.hazard)).toEqual(['natural_hazards']);
  });
});

describe('Buildability 10 (b3): a siting answer names the geocoded address', () => {
  const ia = { kind: 'siting', headline: 'Siting read for Ashburn (PJM): site verdict BUILD on power at 39.01649, -77.45908 (DC Hub site analysis).' };
  const place = { query: '21715 Filigree Ct, Ashburn VA', label: '21715 Filigree Ct, Ashburn, Virginia, 20147', lat: 39.01649, lon: -77.45908, basis: 'address' };
  it('matched_address and the label beside the point', () => {
    const o = withMatchedAddress(ia, place, {});
    expect(o.matched_address).toBe('21715 Filigree Ct, Ashburn, Virginia, 20147');
    expect(o.headline).toContain('on power at 21715 Filigree Ct, Ashburn, Virginia, 20147 (matched address; 39.01649, -77.45908) (DC Hub');
  });
  it('no address, another kind, or the kill switch: unchanged', () => {
    expect(withMatchedAddress(ia, null, {})).toBe(ia);
    expect(withMatchedAddress({ ...ia, kind: 'fiber' }, place, {}).matched_address).toBeUndefined();
    expect(withMatchedAddress(ia, place, { DCHUB_SITING_MATCHED_ADDRESS: '0' })).toBe(ia);
  });
});
