// gdl-fiber-holds-1201.test.mjs — Grok daily MCP leadership note 2026-12-01 (FIBER rotation), NEW items 1, 2, 4-7.
//   1  moratorium rows collapse to one per jurisdiction (Loudoun County listed twice in one VA read); the lead counts
//      jurisdictions; an unlisted jurisdiction is said to be unchecked, not none.
//   2  "not on record" only for what DC Hub lacks: withheld fields say withheld, a source page covers "operator
//      website", a twin row with a power figure drops "power capacity not on record".
//   4  xd-a reads each finalist market's pipeline (one fan-out step after the shortlist).
//   5  fb-c: the on-net lead names reachable carriers and the FCC FTTP filers; no peering-count NE on a point ask.
//   6  fb-d names each end's long-haul routes and a candidate naming both ends; fb-e leads with the metro's IXs.
//   7  no "hold #" in answer text; the "do not state, estimate or infer" instruction rides answer_guide.
// Step results are stubs shaped like the live tool responses (read 2026-12-01); names are fixtures, not DC Hub data.
import { describe, it, expect, afterEach } from 'vitest';
import { buildPermittingAnswer, collapseByJurisdiction } from '../lib/permitting-answer.mjs';
import { buildColocationAnswer, withheldOf } from '../lib/colocation-answer.mjs';
import { buildFiberAnswer, buildFiberRouteAnswer, readinessNames, metroNameRe } from '../lib/fiber-answer.mjs';
import { capacityGridSequence } from '../lib/cross-domain-answer.mjs';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import * as V from '../lib/dcpi-hold-verdicts.mjs';
import { _execResolveArgs } from '../server.mjs';

const ex = (tool, args, result, step = 1) => ({ step, tool, args, status: 'executed', ms: 10, result });

describe('1 moratorium: one row per jurisdiction', () => {
  const R = (o) => ({ class: 'moratorium', country: 'US', scope: 'local', ...o });
  const VA = [
    R({ id: 3990, jurisdiction: 'Loudoun County', state: 'VA', stage: 'enacted', as_of: '2026-11-18', effective_date: '2026-11-17', source_url: 'https://www.loudounnow.com/pause' }),
    R({ id: 3900, jurisdiction: 'Virginia (statewide)', state: 'VA', stage: 'speculative', scope: 'statewide', as_of: '2026-11-12', source_url: 'https://wjla.com/va' }),
    R({ id: 3500, jurisdiction: 'Suffolk', state: 'VA', stage: 'enacted', as_of: '2026-10-01', source_url: 'https://example.org/suffolk' }),
    R({ id: 3100, jurisdiction: 'Loudoun County', state: 'VA', stage: 'enacted', as_of: '2026-09-18', effective_date: '2026-09-15', source_url: 'https://example.org/loudoun-sept' }),
  ];
  const run = (rows) => buildPermittingAnswer({ intent: 'Which Virginia localities have active data center moratoriums?', intent_class: 'permitting' },
    [ex('get_permitting_intel', { class: 'moratorium', state: 'VA' }, { ok: true, count: rows.length, records: rows, page: { total: rows.length } })], new Map());
  it('Loudoun County is listed once, with its earliest enactment and both sources', () => {
    const c = collapseByJurisdiction(VA);
    expect(c).toHaveLength(3);
    const l = c.find((r) => r.jurisdiction === 'Loudoun County');
    expect(l).toMatchObject({ as_of: '2026-11-18', effective_date: '2026-09-15', records_merged: 2 });
    expect(l.sources).toEqual(['https://www.loudounnow.com/pause', 'https://example.org/loudoun-sept']);
    const a = run(VA);
    expect(a.headline.match(/Loudoun County/g)).toHaveLength(1);
    expect(a.headline).toMatch(/^3 jurisdictions with a data-center moratorium record on record in VA \(4 records, 1 merged as repeat reports of the same jurisdiction\)/);
  });
  it('"City of Chesapeake" and "Chesapeake" are one jurisdiction; another state keeps its own', () => {
    const c = collapseByJurisdiction([R({ jurisdiction: 'City of Chesapeake', state: 'VA', as_of: '2026-11-01' }),
      R({ jurisdiction: 'Chesapeake', state: 'VA', as_of: '2026-10-01' }), R({ jurisdiction: 'Chesapeake', state: 'OH', as_of: '2026-10-01' })]);
    expect(c).toHaveLength(2);
  });
  it('an unlisted jurisdiction is unchecked, not none', () => {
    expect(run(VA).not_established.join(' ')).toMatch(/a jurisdiction not listed here is unchecked, which is not a finding of none/);
  });
});

describe('2 specs: withheld is not "not on record"', () => {
  const metro = { id: 'northern-virginia', label: 'Northern Virginia', dcpi_slug: 'northern-virginia', query: 'Ashburn', state: 'VA' };
  const ctx = { intent: 'Vantage Ashburn II colocation', intent_class: 'colocation', metro, metros: [] };
  const fac = (data, p = {}) => ex('get_facility', { slug: 'vantage-ashburn-ii' }, { ...p, data: { name: 'Vantage Ashburn II', provider: 'Vantage', city: 'Ashburn', state: 'VA', ...data } }, 2);
  const ne = (a) => (a.not_established || []).join(' ');
  const DCPI = ex('get_market_dcpi_rank', { market_slug: 'northern-virginia' }, { verdict: 'CAUTION', composite_score: 50, as_of: '2026-12-01' }, 3);
  it('a source page on record covers "operator website"; withheld fields say withheld', () => {
    const a = buildColocationAnswer(ctx, [DCPI, fac({ source_url: 'https://vantage-dc.com/ashburn', power_mw: null,
      specs_not_on_record: ['tier_level', 'operator_url', 'address', 'power_mw'] }, { withheld_fields: ['address', 'power_mw'] })], new Map());
    expect(ne(a)).not.toMatch(/operator website/);
    expect(ne(a)).toContain('Vantage Ashburn II: tier level not on record in DC Hub.');
    expect(ne(a)).toContain('Vantage Ashburn II: address, power capacity (MW) withheld at this access level.');
  });
  it('a twin row in the run with a power figure drops "power capacity not on record"', () => {
    const search = ex('search_facilities', { query: 'Vantage Ashburn' }, { data: [{ name: 'Vantage Ashburn II', slug: 'vantage-ashburn-ii-twin', canonical_slug: 'vantage-ashburn-ii', power_mw: 80 }] }, 1);
    const a = buildColocationAnswer(ctx, [search, fac({ specs_not_on_record: ['tier_level', 'power_mw'] })], new Map());
    expect(ne(a)).not.toMatch(/power capacity/);
    expect(ne(a)).toContain('tier level not on record');
  });
  it('withheldOf reads withheld_fields, preview.withheld_fields and <field>_withheld keys', () => {
    expect([...withheldOf({ preview: { withheld_fields: ['address'] } }, { capacity_mw_withheld: true })].sort()).toEqual(['address', 'power_mw']);
  });
});

describe('4 xd-a reads each finalist market\'s pipeline', () => {
  it('a get_pipeline fan-out step follows the shortlist and resolves to the finalist slugs', () => {
    const seq = capacityGridSequence({ mw: 50, deadline: { months: 24, by: '2028-11' } });
    const p = seq.find((s) => s.tool === 'get_pipeline');
    expect(p).toMatchObject({ depends_on: [1], estimated_calls: 3 });
    expect(seq.indexOf(p)).toBeLessThan(seq.findIndex((s) => s.tool === 'source_capacity'));
    const r = _execResolveArgs(p.args_hint, { slug: ['midland-tx', 'upper-michigan', 'williston-nd'] }, {}, true);
    expect(r.unresolved).toBeFalsy();
    expect(JSON.stringify(r)).toContain('midland-tx');
    expect(JSON.stringify(r)).toContain('upper-michigan');
  });
});

describe('5 fb-c: the point lead names who is reachable', () => {
  const READY = { near_net_bucket: 'near-net', nearest_carrier_km: 0.48, lat: 39.04, lon: -77.49,
    top_carriers: [{ carrier: 'Google LLC', distance_km: 0.48 }, { carrier: 'Amazon.com', distance_km: 0.48 }, { carrier: 'Oracle Cloud', distance_km: 0.48 }, { carrier: 'Microsoft', distance_km: 0.87 }],
    fttp_providers: { top_providers: [{ brand: 'Verizon' }, { brand: 'Lightpath' }, { brand: 'Xfinity' }, { brand: 'Cox Communications' }] } };
  const PEER = { connectivity: { facilities_nearby: 50, total_ix_presence: 63, total_networks: 923,
    top_facilities: [{ name: 'Equinix DC1-DC15,DC21-DC22 - Ashburn', ix_count: 9, net_count: null }, { name: 'CoreSite - Reston (VA1)', ix_count: 6, net_count: 85 }] }, location: { radius_deg: 0.5 } };
  it('names up to 3 carriers and the FCC FTTP filers; drops the peering-count NE', () => {
    expect(readinessNames(READY)).toBe('Reachable carriers nearest the point: Google LLC (0.48 km), Amazon.com (0.48 km), Oracle Cloud (0.48 km) (PeeringDB carrier presence).'
      + ' Fiber (FTTP) filers in the area: Verizon, Lightpath, Xfinity (FCC Broadband Data Collection, last-mile fiber-to-the-premises).');
    const a = buildFiberAnswer({ intent: 'Is 39.04, -77.49 on-net for fiber?', intent_class: 'fiber', point_given: true },
      [ex('get_fiber_readiness', { lat: 39.04, lon: -77.49 }, READY, 1), ex('get_peering_intel', { lat: 39.04, lon: -77.49 }, PEER, 2)], new Map());
    expect(a.headline).toMatch(/^Fiber at 39\.04, -77\.49: near-net, nearest carrier 0\.48 km .*Reachable carriers nearest the point: Google LLC/);
    expect(a.headline).toContain('Lightpath');
    expect(a.not_established.join(' ')).not.toMatch(/No network count for/);
  });
  it('a withheld or missing carrier list adds nothing', () => { expect(readinessNames({ near_net_bucket: 'near-net' })).toBe(''); });
});

describe('6 fb-d route names, fb-e exchanges', () => {
  const phx = { label: 'Phoenix', dcpi_slug: 'phoenix' };
  const la = { label: 'Los Angeles', dcpi_slug: 'los-angeles' };
  const f = (name, carrier) => ({ type: 'Feature', properties: { name, carrier, route_type: 'longhaul' } });
  const end = (slug, feats) => ({ tool: 'get_fiber_intel', args: { market: slug, route_type: 'longhaul' },
    p: { features: feats, provenance: { as_of: '2026-03-15' } } });
  const lat = { tool: 'cluster_sites_by_latency', args: {}, p: { pairs: [{ est_rtt_us: 7900, floor_rtt_us: 5600, distance_km: 575 }] } };
  it('each end lists its routes; a route naming both ends is a candidate', () => {
    const a = buildFiberRouteAnswer({ a: phx, b: la }, [
      end('phoenix', [f('PHX-Denver I-25', 'Zayo'), f('LA-Phoenix I-10', 'Zayo'), f('Phoenix - Tucson', 'Lumen')]),
      end('los-angeles', [f('LA-San Diego', 'Zayo'), f('LA-Las Vegas I-15', 'Lumen'), f('LA-SF Coast', 'AT&T')]), lat]);
    const phxLine = a.evidence.find((e) => e.startsWith('Long-haul routes on record touching Phoenix:'));
    const laLine = a.evidence.find((e) => e.startsWith('Long-haul routes on record touching Los Angeles:'));
    expect(phxLine.split(';').length).toBeGreaterThanOrEqual(2);
    expect(laLine.split(';').length).toBeGreaterThanOrEqual(2);
    expect(phxLine).toMatch(/^Long-haul routes on record touching Phoenix: LA-Phoenix I-10 \(Zayo\)/);
    expect(a.headline).toMatch(/^Candidate long-haul routes for Phoenix to Los Angeles \(the route name names both ends\): LA-Phoenix I-10 \(Zayo\)/);
    expect(a.routes_candidate).toEqual(['LA-Phoenix I-10']);
  });
  it('"LA" never matches "Las Vegas"; "Pheonix" reads as Phoenix', () => {
    expect(metroNameRe(la).test('LA-Las Vegas I-15')).toBe(true);
    expect(metroNameRe(la).test('Las Vegas - Reno')).toBe(false);
    expect(metroNameRe(phx).test('[La - Pheonix - Dallas]')).toBe(true);
  });
  it('an exchange ask leads with the metro\'s IX points, then the facilities', () => {
    const metro = ex('get_metro_fiber', { market: 'Northern Virginia' }, { market: 'Northern Virginia', baseline: { as_of: '2026-03-17' },
      summary: { total_carriers: 6, key_ix_points: ['Equinix Ashburn IX', 'DE-CIX New York (Ashburn PoP)'], key_carrier_hotels: ['Equinix DC1-DC21'] } }, 1);
    const peer = ex('get_peering_intel', { lat: 39.04, lon: -77.49 }, { connectivity: { facilities_nearby: 50,
      top_facilities: [{ name: 'Equinix DC1-DC15,DC21-DC22 - Ashburn', ix_count: 9, net_count: 530 }] } }, 2);
    const a = buildFiberAnswer({ intent: 'Which internet exchanges serve Northern Virginia?', intent_class: 'fiber' }, [metro, peer], new Map());
    expect(a.headline).toMatch(/^Internet exchanges in Northern Virginia: Equinix Ashburn IX; DE-CIX New York \(Ashburn PoP\)/);
    expect(a.headline).toContain('Facilities with the most networks on PeeringDB: Equinix DC1-DC15,DC21-DC22 - Ashburn');
  });
});

describe('7 no hold id in answer text', () => {
  afterEach(() => { delete process.env.DCHUB_DCPI_HOLD_KEYLESS; });
  it('a redacted verdict says not available, with no hold id; answer_guide carries the instruction', () => {
    process.env.DCHUB_DCPI_HOLD_KEYLESS = '1';
    const res = { content: [{ type: 'text', text: 'Midland–Odessa, Texas (ERCOT): DCPI BUILD (72). Queue: 461.4 GW requested.' }],
      structuredContent: { intent_answer: { headline: 'Midland–Odessa, Texas (ERCOT): DCPI BUILD (72). Queue: 461.4 GW requested.', not_established: [] },
        answer_guide: 'Quote concrete numbers.' } };
    const out = V.withKeylessHeldVerdicts(res, { keyless: true });
    const ia = JSON.stringify(out.structuredContent.intent_answer) + out.content[0].text;
    expect(ia).not.toMatch(/hold #|do not state/i);
    expect(ia).toContain('DCPI verdict not available for this market right now');
    expect(out.structuredContent.answer_guide).toContain(V.GUIDE_HELD);
    expect(out.structuredContent.dcpi_hold.note).toBe(V.HOLD_NOTE);
    expect(JSON.stringify(out)).not.toContain('117162');   // Grok recheck 2026-12-03: the note carries no id either
  });
  it('an answer that already says not available (nothing to scrub) still gets the guide sentence', () => {
    process.env.DCHUB_DCPI_HOLD_KEYLESS = '1';
    const res = { structuredContent: { intent_answer: { headline: 'Dallas: DCPI verdict not available for this market right now.' }, answer_guide: 'Quote.' } };
    const out = V.withKeylessHeldVerdicts(res, { keyless: true });
    expect(out.structuredContent.answer_guide).toBe(`Quote. ${V.GUIDE_HELD}`);
  });
  it('keyed callers are untouched', () => {
    process.env.DCHUB_DCPI_HOLD_KEYLESS = '1';
    const res = { structuredContent: { intent_answer: { headline: 'Dallas: DCPI BUILD (72).' } } };
    expect(V.withKeylessHeldVerdicts(res, { keyless: false })).toBe(res);
  });
});
