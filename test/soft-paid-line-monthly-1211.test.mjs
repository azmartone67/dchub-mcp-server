// Free monthly analyze_site runs (owner 2026-10-10, option ii): a key below Pro
// gets 3 FULL answers per UTC month, counted by the backend
// (dchub-backend routes/mcp_lp_free_runs.py), then the preview.
// Real server.mjs app on loopback, stub backend whose counter mimics the real
// endpoint (limit 3, consume/release/peek); no network, no disk writes.
// Soft paid line (owner 2026-12-10, reworded 2026-12-11 to the monthly runs): lib/soft-paid-line.mjs.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';

const SHORT = 'https://dchub.cloud/u/k7m2pq';
const FREE_KEY = 'dch_trial_FREEmonthly0123456789abcdef';
const UA = { 'user-agent': 'Claude-User' };
const ARGS = { lat: 33.45, lon: -112.07 };
const FULL = {
  success: true, lat: 33.45, lon: -112.07, overall_score: 83.7, verdict: 'BUILD',
  factors: { power: { score: 91, verdict: 'BUILD' }, fiber: { score: 64, verdict: 'CAUTION' } },
  nearest_substations: { substations_in_radius: 7, search_radius_km: 50,
    substations: [{ name: 'Test Sub XYZ', hifld_id: 'H123', max_kv: 230, distance_km: 2.4 }] },
};

let H, fence;
let used = 0, LIMIT = 3, counterDown = false, siteDown = false, pack = 0;
const ops = [];

async function settle(quietMs = 300, maxMs = 6000) {
  const t0 = Date.now(); let n = H.hits.length, last = Date.now();
  while (Date.now() - t0 < maxMs) {
    await new Promise((r) => setTimeout(r, 40));
    if (H.hits.length !== n) { n = H.hits.length; last = Date.now(); }
    else if (Date.now() - last >= quietMs) return;
  }
}
async function call(key) {
  const hdr = { ...UA, ...(key ? { 'x-api-key': key } : {}) };
  const init = await H.init('/mcp', 'claude-ai', hdr);
  const sid = init.headers.get('mcp-session-id');
  const before = H.hits.length;
  const r = await H.call('/mcp', 'analyze_site', ARGS, { ...hdr, ...(sid ? { 'mcp-session-id': sid } : {}) });
  await settle();
  const hits = H.hits.slice(before);
  const res = r.msg && r.msg.result;
  const track = hits.filter((h) => h.path === '/api/v1/mcp/track' && h.body && h.body.tool === 'analyze_site');
  return {
    res, sc: (res && res.structuredContent) || {},
    text: ((res && res.content) || []).map((x) => x.text || '').join('\n'),
    status: track.map((t) => t.body.status),
    signals: hits.filter((h) => h.path === '/api/v1/mcp/signal-paywall' && h.body).map((h) => h.body),
    counterHits: hits.filter((h) => h.path === '/api/v1/mcp/lp-free-runs').map((h) => h.body),
  };
}

beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({
    extraRoutes: (p, req, body) => {
      if (p === '/api/v1/keys/validate' && body && body.api_key === FREE_KEY) {
        return { valid: true, tier: 'free', developer_id: null, email: null, tier_detail: { users_plan: null } };
      }
      if (p === '/api/v1/mcp/lp-free-runs') {
        ops.push(body.op);
        if (counterDown) return { status: 500, body: { error: 'boom' } };
        if (body.op === 'consume') {
          // P5 (be#6853): past the free runs, a purchased pack report, tagged with its charge_ref.
          if (used >= LIMIT && pack > 0) {
            pack -= 1;
            return { ok: true, allowed: true, used, limit: LIMIT, remaining: 0, resets_at: '2026-11-01T00:00:00Z',
                     source: 'purchased', charge_ref: 'site5:7', purchased_remaining: pack };
          }
          const allowed = used < LIMIT; if (allowed) used += 1;
          return { ok: true, allowed, used, limit: LIMIT, remaining: Math.max(0, LIMIT - used),
                   resets_at: '2026-11-01T00:00:00Z', email_bound: false };
        }
        if (body.op === 'release' && body.charge_ref === 'site5:7') { pack += 1; return { ok: true, allowed: false, used, limit: LIMIT }; }
        if (body.op === 'release') { used = Math.max(0, used - 1); return { ok: true, allowed: false, used, limit: LIMIT }; }
        return { ok: true, allowed: used < LIMIT, used, limit: LIMIT };
      }
      if (p === '/api/v1/relay/short') return { ok: true, url: SHORT };
      if (p === '/api/site-score') {
        if (siteDown) return { status: 503, body: { error: 'upstream down' } };
        return { ...FULL };
      }
      return undefined;
    },
  });
}, 120_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });
beforeEach(() => { delete process.env.DCHUB_SOFT_PAID_LINE; used = 0; LIMIT = 3; counterDown = false; siteDown = false; pack = 0; ops.length = 0; delete process.env.DCHUB_LP_FREE_RUNS; });

const LINE = "You've used this month's free full site reports. More depth on this land and site answer is on a paid DC Hub licence.";

describe('soft paid line after the month\'s free full site reports are used', () => {
  it('runs 1-3 carry no soft paid line; run 4 says it once, with the answer\'s own /u/ link', async () => {
    for (let i = 1; i <= 3; i++) {
      const r = await call(FREE_KEY);
      expect(r.status, `run ${i}`).toContain('lp_free_full');
      expect(r.text).not.toContain("You've used this month's free full site reports");
    }
    const r4 = await call(FREE_KEY);
    expect(r4.sc.human_url).toBe(SHORT);
    const lines = (r4.res.content || []).map((b) => b.text || '').filter((t) => t.startsWith("You've used"));
    expect(lines).toEqual([LINE + ' Open this to continue: ' + SHORT]);
    expect(r4.sc.free_monthly_runs.message_for_user).toBe(LINE + ' Open this to continue: ' + SHORT);
    expect(r4.sc.free_monthly_runs).toMatchObject({ reason: 'free_monthly_limit_reached', used: 3, limit: 3 });
    expect(lines[0]).not.toMatch(/\$|\/mo\b|\bPro\b|Enterprise|Developer plan/);
    expect(r4.sc.overall_score ?? null, 'gating unchanged: the score is still withheld').toBe(null);
  });

  it('DCHUB_SOFT_PAID_LINE=0 restores the old line', async () => {
    process.env.DCHUB_SOFT_PAID_LINE = '0';
    for (let i = 1; i <= 3; i++) await call(FREE_KEY);
    const r4 = await call(FREE_KEY);
    expect(r4.text).toContain("You've used your 3 full site analyses this month");
    expect(r4.text).not.toContain("You've used this month's free full site reports");
  });
});
