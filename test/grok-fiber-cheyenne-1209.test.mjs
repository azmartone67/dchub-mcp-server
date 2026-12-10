// Grok 2026-12-09 FIBER NEW 4 recheck (planner 5.94): "fiber and IX options in Cheyenne WY" planned get_metro_fiber and
// get_peering_intel with empty args and led "The fiber reads for the place asked ran but returned no figure".
import { describe, it, expect } from 'vitest';
import { metroFiberSequence } from '../lib/plan-routing.mjs';
import { buildFiberAnswer } from '../lib/fiber-answer.mjs';
import { _planQuery } from '../server.mjs';

const outlook = { slug: 'cheyenne', name: 'Cheyenne', state: 'WY', iso: 'WECC', basis: 'dcpi_index' };

describe('a DCPI market with no curated fiber metro', () => {
  it('names the market on the metro read and waits on a geocoded point for peering', () => {
    const seq = metroFiberSequence({ __outlook: outlook }, 'fiber and IX options in Cheyenne WY');
    const mf = seq.find((s) => s.tool === 'get_metro_fiber');
    const pi = seq.find((s) => s.tool === 'get_peering_intel');
    expect(mf.args_hint).toEqual({ market: 'Cheyenne' });
    expect(pi.args_hint).toEqual({ lat: '<site lat>', lon: '<site lon>' });
    expect(pi.why).toMatch(/Cheyenne, WY/);
  });
  it('a curated metro keeps its own point; no place keeps the directory read', () => {
    const dal = metroFiberSequence({ __outlook: { ...outlook, slug: 'dallas', name: 'Dallas', state: 'TX' } }, 'fiber and IX options in Dallas');
    expect(dal.find((s) => s.tool === 'get_peering_intel').args_hint.lat).toBeTypeOf('number');
    const none = metroFiberSequence({}, 'which metro has the most IX options');
    expect(none.find((s) => s.tool === 'get_peering_intel').args_hint).toEqual({});
    expect(none.find((s) => s.tool === 'get_metro_fiber').args_hint).toEqual({});
  });
});

describe('the answer names the place and says why no curated list answers', () => {
  const metroP = { market: 'Cheyenne', summary: null, carriers: [],
    baseline: { as_of: '2026-03-17' },
    curated_unavailable: { status: 'unavailable', reason: "no curated carrier profile matches 'Cheyenne' (no curated market matches); DC Hub curates 19 US metros in metro_dark_fiber. Call get_metro_fiber with no market for the list." },
    presence_carriers: { status: 'ok', total_carriers: 12, total_facilities: 12, as_of: '2026-05-19T12:32:12' } };
  const peerP = { connectivity: { facilities_nearby: 4, ix_names: [], ix_names_basis: 'PeeringDB ixfac + ix, read live', total_ix_presence: 0, total_networks: 13,
    top_facilities: [{ name: 'ACT Cheyenne', city: 'Cheyenne', ix_count: 0, net_count: 6 }, { name: 'Lunavi - Cheyenne', city: 'Cheyenne', ix_count: 0, net_count: 4 }] },
    location: { lat: 41.14, lng: -104.82, radius_deg: 0.5 }, citation: { retrieved_at: '2026-12-09T07:19:37Z' } };
  const run = () => buildFiberAnswer({ intent: 'fiber and IX options in Cheyenne WY' }, [
    { step: 1, tool: 'get_metro_fiber', status: 'executed', args: { market: 'Cheyenne' }, result: metroP },
    { step: 2, tool: 'get_peering_intel', status: 'executed', args: { lat: 41.14, lon: -104.82 }, result: peerP },
  ], null);
  it('leads with the live IX read at Cheyenne and the curated reason', () => {
    const h = run().headline;
    expect(h).toMatch(/PeeringDB lists no internet exchange within about 56 km of Cheyenne across the 4 facilities/);
    expect(h).toMatch(/No curated exchange list answers instead: no curated carrier profile matches 'Cheyenne'/);
    expect(h).not.toMatch(/the place asked|returned no figure|Call get_metro_fiber/);
  });
});

describe('review: a curated metro whose profile lists no exchange is not called uncurated', () => {
  it('says the curated profile lists no exchange', () => {
    const out = buildFiberAnswer({ intent: 'IX options in Phoenix' }, [
      { step: 1, tool: 'get_metro_fiber', status: 'executed', args: { market: 'Phoenix' },
        result: { market: 'Phoenix', summary: { total_carriers: 9, key_ix_points: [] }, baseline: { as_of: '2026-03-17' } } },
      { step: 2, tool: 'get_peering_intel', status: 'executed', args: { lat: 33.45, lon: -112.07 },
        result: { connectivity: { facilities_nearby: 20, total_ix_presence: 3, ix_names: [], total_networks: 80 }, location: { radius_deg: 0.5 } } },
    ], null);
    expect(out.headline).toMatch(/DC Hub's curated Phoenix profile lists no exchange/);
    expect(out.headline).not.toMatch(/no curated fiber profile/);
  });
});

describe('Grok 12-09 recheck: a keyless read withholds the IX count', () => {
  const metroP = { market: 'Cheyenne', summary: null, curated_unavailable: { status: 'unavailable', reason: "no curated carrier profile matches 'Cheyenne'." },
    presence_carriers: { status: 'ok', total_carriers: 12, total_facilities: 12, as_of: '2026-05-19T12:32:12' } };
  const conn = (extra) => ({ connectivity: { facilities_nearby: 4, ix_names: [], total_ix_presence: null, total_networks: null,
    top_facilities: [{ name: 'ACT Cheyenne', ix_count: null, net_count: null }], ...extra }, location: { radius_deg: 0.5 } });
  const run = (p) => buildFiberAnswer({ intent: 'fiber and IX options in Cheyenne WY' }, [
    { step: 1, tool: 'get_metro_fiber', status: 'executed', args: { market: 'Cheyenne' }, result: metroP },
    { step: 2, tool: 'get_peering_intel', status: 'executed', args: { lat: 41.14, lon: -104.82 }, result: p },
  ], null).headline;
  it('an empty exchange-kind list is "no internet exchange", not "IX presence"', () => {
    const h = run(conn({ ix_names_kind: 'exchange' }));
    expect(h).toMatch(/PeeringDB lists no internet exchange within about 56 km of Cheyenne across the 4 facilities/);
    expect(h).not.toMatch(/IX presence/);
  });
  it('no marker and a withheld count says the count is withheld', () => {
    const h = run(conn({}));
    expect(h).toMatch(/the IX count is withheld at this access level/);
    expect(h).not.toMatch(/IX presence across/);
  });
});

// Grok FIBER recheck 2026-12-09: "what internet exchanges are near Cheyenne, Wyoming" scored site_analysis on the
// "near <Place>" pattern alone and read site risk, while "in Cheyenne" read fiber. An IX ask with no other site factor
// is a fiber ask; a whole-site or risk ask keeps its class.
describe('an IX ask "near <place>" plans fiber (Grok 2026-12-09)', () => {
  const cls = (q) => _planQuery(q, {}).intent_class;
  const tools = (q) => (_planQuery(q, {}).recommended_sequence || []).map((s) => s.tool);
  it('reads fiber for near-place IX and peering wordings', () => {
    for (const q of ['what internet exchanges are near Cheyenne, Wyoming', 'internet exchanges near Dallas, Texas', 'peering near Boise, Idaho']) {
      expect(cls(q), q).toBe('fiber');
    }
    expect(tools('what internet exchanges are near Cheyenne, Wyoming')).toEqual(['get_metro_fiber', 'get_peering_intel', 'get_fiber_intel']);
  });
  it('keeps a whole-site or risk ask, and a plain near-place ask, as before', () => {
    expect(cls('evaluate a site near Cheyenne, Wyoming for power and peering')).toBe('site_analysis');
    expect(cls('IX and water risk near Cheyenne, Wyoming')).toBe('water_climate');
    expect(cls('data centers near Ashburn, Virginia')).toBe('site_analysis');
  });
});
