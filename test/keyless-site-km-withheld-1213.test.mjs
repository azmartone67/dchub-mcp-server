// Grok 2026-12-13 (40.51,-79.20, capacity_mw 5): a keyless caller's daily full analyze_site run served
// market_verdict.distance_km 68.4 and "This point is 68 km from the centre of the Pittsburgh market", while the keyless
// preview said only "more than 50 km". The keyless daily run now withholds the km the way every keyless preview does
// (lib/site-distance-withhold.mjs). Real server.mjs on loopback, stub backend (test/keyless-site-full-daily.test.mjs).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';
import { withholdMarketDistance, bandedDistanceNote } from '../lib/site-distance-withhold.mjs';

const ARGS = { lat: 40.51, lon: -79.2, capacity_mw: 5 };
const NOTE = 'This point is 68 km from the centre of the Pittsburgh market';
const FULL = {
  success: true, lat: 40.51, lon: -79.2, overall_score: 61.2, verdict: 'CAUTION',
  factors: { power: { score: 70, verdict: 'CAUTION' } },
  nearest_substations: { substations_in_radius: 3, search_radius_km: 50,
    substations: [{ name: 'Test Sub HC', max_kv: 345, distance_km: 4.1 }] },
  market_verdict: { market: 'Pittsburgh', slug: 'pittsburgh', verdict: 'AVOID', as_of: '2026-12-13',
    proximity: 'nearby_market', distance_km: 68.4, distance_note: NOTE },
};

let H, fence, ipN = 1;
const freshIp = () => `203.0.113.${100 + ipN++}`;
async function call(ip) {
  const hdr = { 'user-agent': 'Claude-User', 'x-forwarded-for': ip };
  const init = await H.init('/mcp', 'claude-ai', hdr);
  const sid = init.headers.get('mcp-session-id');
  const r = await H.call('/mcp', 'analyze_site', ARGS, { ...hdr, ...(sid ? { 'mcp-session-id': sid } : {}) });
  const res = r.msg && r.msg.result;
  return { sc: (res && res.structuredContent) || {}, all: JSON.stringify(res || {}) };
}

beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: (p) => (p === '/api/site-score' ? JSON.parse(JSON.stringify(FULL)) : undefined) });
}, 120_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });
beforeEach(() => { delete process.env.DCHUB_KEYLESS_MARKET_KM_BAND; delete process.env.DCHUB_KEYLESS_SITE_KM_WITHHOLD; });

describe('keyless daily site run withholds the km to the market centre (real loopback)', () => {
  it('band on: the daily full run says "more than 50 km" and no 68 / 68.4 anywhere', async () => {
    process.env.DCHUB_KEYLESS_MARKET_KM_BAND = '1';
    const r = await call(freshIp());
    expect(r.sc.daily_site_runs, 'this is the daily full run').toBeDefined();
    expect(r.all).toContain('Test Sub HC');            // the full answer, not the preview
    const mv = r.sc.market_verdict || {};
    expect(mv.distance_km).toBeNull();
    expect(mv._distance_km_withheld).toBe(true);
    expect(mv.distance_note).toContain('more than 50 km from the centre of the Pittsburgh market');
    expect(r.all).not.toMatch(/\b68(\.4)?\s*km\b|"distance_km":\s*68/);
  }, 60_000);
  it('band off: "well away", still no figure', async () => {
    const r = await call(freshIp());
    expect(r.sc.daily_site_runs).toBeDefined();
    expect((r.sc.market_verdict || {}).distance_note).toContain('well away from the centre of');
    expect(r.all).not.toMatch(/\b68(\.4)?\s*km\b|"distance_km":\s*68/);
  }, 60_000);
  it('kill switch DCHUB_KEYLESS_SITE_KM_WITHHOLD=0 serves the run as before', async () => {
    process.env.DCHUB_KEYLESS_SITE_KM_WITHHOLD = '0';
    const r = await call(freshIp());
    expect((r.sc.market_verdict || {}).distance_km).toBe(68.4);
  }, 60_000);
});

describe('withholdMarketDistance', () => {
  it('leaves a non-market distance (the nearest substation) alone', () => {
    const out = withholdMarketDistance({ structuredContent: FULL }, { band: true }).structuredContent;
    expect(out.nearest_substations.substations[0].distance_km).toBe(4.1);
  });
  it('a point inside 50 km is never told "more than 50 km"', () => {
    expect(bandedDistanceNote('This point is 30 km from the centre of X', 30, { band: true })).toBe('This point is well away from the centre of X');
  });
});

describe('find_sites preview: the same band', () => {
  const cand = (km) => ({ candidates: [{ lat: 40.51, lon: -79.2,
    market: { market: 'Pittsburgh', distance_km: km, distance_note: `This point is ${km} km from the centre of the Pittsburgh market` } }] });
  it('band on, past 50 km: "more than 50 km", distance_band, no figure', async () => {
    process.env.DCHUB_KEYLESS_MARKET_KM_BAND = '1';
    const S = await import('../server.mjs');
    const m = S._coarsenFindSites(cand(68.4)).candidates[0].market;
    expect(m.distance_km).toBeNull();
    expect(m.distance_note).toContain('more than 50 km from the centre of');
    expect(m.distance_band).toBe('over_50_km');
  });
  it('band on, inside 50 km: "well away", no band', async () => {
    process.env.DCHUB_KEYLESS_MARKET_KM_BAND = '1';
    const S = await import('../server.mjs');
    const m = S._coarsenFindSites(cand(30)).candidates[0].market;
    expect(m.distance_note).toContain('well away');
    expect(m.distance_band).toBeUndefined();
  });
});
