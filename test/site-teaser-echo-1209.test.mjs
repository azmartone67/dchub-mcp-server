// site-teaser-echo-1209.test.mjs — Grok siting chain VA/PJM 2026-12-09, item 6. The keyless analyze_site teaser echoes
// the caller's own candidate_id (args first, else the backend's echo.candidate_id) and the backend's coordinate_source
// when present. Nothing else is added (no coordinates, scores or bands), and a backend that sends neither field (live
// until be!316 ships) leaves the teaser exactly as before. Real server.mjs app on loopback, stub backend; no network.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';

process.env.DCHUB_KEYLESS_SITE_FULL = '0';
process.env.DCHUB_LEAN_RESPONSES = '0';
// The inner wall's own teaser, as test/analyze-site-email-unlock-teaser.test.mjs pins it (the gated-preview reshape only
// adds unlock_url beside it; lib/gated-preview.mjs).
process.env.DCHUB_GATED_PREVIEW = '0';
process.env.DCHUB_KEYLESS_NO_PLAN_WORDING = '0';
const UA = { 'user-agent': 'Claude-User' };
let H, fence, ipN = 0, extra = {};
const SITE = () => ({
  success: true, location: { lat: 37.9, lon: -77.4, state: 'VA' }, overall_score: 81.8,
  scores: { power_infrastructure: 96.9, fiber_connectivity: 64.2, gas_pipeline_access: 55.1, market_conditions: 72.3, risk_resilience: 48.6 },
  nearby: { facilities_100km: 41, substations_50km: 12, gas_pipelines_50km: 3, power_plants_80km: 9 },
  source: 'DC Hub Site Intelligence', ...extra,
});
async function call(args) {
  const hdr = { ...UA, 'x-dc-client-ip': `198.51.100.${++ipN}` };
  const init = await H.init('/mcp', 'claude-ai', hdr);
  const sid = init.headers.get('mcp-session-id');
  const r = await H.call('/mcp', 'analyze_site', args, { ...hdr, ...(sid ? { 'mcp-session-id': sid } : {}) });
  const sc = ((r.msg && r.msg.result) || {}).structuredContent || {};
  return sc;
}
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({
    extraRoutes: (p, _req, body) => {
      if (p === '/api/v1/mcp/lp-free-runs') return { ok: true, allowed: false, used: 3, limit: 3, remaining: 0, resets_at: '2026-12-31T00:00:00Z' };
      if (p === '/api/v1/relay/short') return body && body.relay_url ? { ok: true, url: 'https://dchub.cloud/u/abcdef' } : { status: 500, body: {} };
      if (p === '/api/site-score') return SITE();
      return undefined;
    },
  });
}, 120_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });
beforeEach(() => { extra = {}; process.env.DCHUB_B2_SITE_HEADLINE = '0'; });

describe('item 6: keyless analyze_site teaser echoes the caller\'s candidate', () => {
  it('candidate_id from the caller\'s args and coordinate_source from the backend ride the teaser', async () => {
    extra = { coordinate_source: 'candidate_mint', echo: { candidate_id: 'cand_other' } };
    const sc = await call({ lat: 37.9, lon: -77.4, candidate_id: 'cand_pjm_abc123' });
    expect(sc.site_teaser).toBeTruthy();
    expect(sc.site_teaser.candidate_id).toBe('cand_pjm_abc123');
    expect(sc.site_teaser.coordinate_source).toBe('candidate_mint');
    expect(Object.keys(sc.site_teaser).sort()).toEqual(['candidate_id', 'coordinate_source', 'locked', 'note', 'power_infrastructure', 'unlock_url', 'verdict']);
  });

  it('no candidate_id and no coordinate_source from the backend: the teaser is unchanged', async () => {
    const sc = await call({ lat: 37.9, lon: -77.4 });
    expect(sc.site_teaser).toBeTruthy();
    expect(Object.keys(sc.site_teaser).sort()).toEqual(['locked', 'note', 'power_infrastructure', 'unlock_url', 'verdict']);
  });
});

describe('_siteTeaserEcho (pure)', () => {
  // Imported after the harness has pointed server.mjs at its stub backend (a top-level import loads it first).
  let _siteTeaserEcho;
  beforeAll(async () => { ({ _siteTeaserEcho } = await import('../server.mjs')); });
  const t = { verdict: 'BUILD', power_infrastructure: 'BUILD', locked: [], note: 'n' };
  it('falls back to the backend echo.candidate_id', () => {
    expect(_siteTeaserEcho(t, {}, { echo: { candidate_id: 'cand_x1' } })).toEqual({ ...t, candidate_id: 'cand_x1' });
  });
  it('drops an unknown coordinate_source and a malformed id; never adds coordinates', () => {
    const o = _siteTeaserEcho(t, { candidate_id: 'bad id <x>', lat: 1, lon: 2 }, { coordinate_source: 'guess', location: { lat: 1, lon: 2 } });
    expect(o).toEqual(t);
  });
});
