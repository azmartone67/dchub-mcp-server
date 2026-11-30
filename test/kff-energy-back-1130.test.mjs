// kff-energy-back-1130.test.mjs — the keyless first full answer on the energy tools, back behind a flag.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import * as F from '../lib/keyless-first-full.mjs';
import { keylessCallerSeat } from '../lib/keyless-full-trial.mjs';
import { assignArm, ARM_CONTROL } from '../lib/continuation.mjs';
process.env.DCHUB_TOP_METROS_FREE = '0';
process.env.DCHUB_LEAN_RESPONSES = '0';

const BASE = 'https://backend.kff-energy-1130.test';
const SECRET = 'keyless-first-full-gating-internal-key-not-real';
const GI = {
  iso: 'PJM', demand_mw: 93825, demand_period: '2026-11-14T14', peak_mw: 102346, min_mw: 85900, load_factor: 0.839,
  queue_depth_gw: 373.6, queue_depth_basis: 'generation_queue', market_count: 64, build_count: 0, build_rate_pct: 0,
  generation_mix: { NG: { mw: 40289 }, NUC: { mw: 30748 } }, as_of: '2026-11-14T14:00:00Z',
  demand_24h: Array.from({ length: 8 }, (_, i) => ({ period: `2026-11-14T${String(i + 1).padStart(2, '0')}`, mw: 90000 + i * 400 })),
};
const QUEUE = {
  iso: 'PJM', total_projects: 1174, total_gw: 373.6, as_of: '2026-11-14',
  by_fuel: { solar: 120.1, storage: 90.2, gas: 60.3 },
  projects: Array.from({ length: 6 }, (_, i) => ({ name: `Q${i}`, mw: 100 + i, fuel: 'solar', status: 'active', state: 'PA' })),
};
const ENERGY = { success: true, avg_rate_kwh: 0.2341, scope: 'iso_footprint_avg', filter: { iso: 'CAISO', sector: 'all', state: null },
  retail_rates: { avg_cents_kwh: 23.41, latest_period: '2026', max_cents_kwh: 30.1, min_cents_kwh: 18.2, states_covered: 1 } };
const ARGS = {
  get_grid_intelligence: { iso: 'PJM' },
  get_interconnection_queue: { iso: 'PJM' },
  get_grid_data: { iso: 'PJM' },
  get_energy_prices: { iso: 'CAISO' },
};
// The stamp on a paid-full-only decision tool, lane on or off: preview on every non-paid seat, no email promise.
const PREVIEW_REASON = (tool) => 'NOT APPLICABLE: `' + tool + '` is a preview on every non-paid seat (anonymous, DC Hub key, '
  + 'trial, email-bound); no daily full-answer budget is charged for it. This result is partial: some fields are not '
  + 'included at this access level.';

const writes = { track: [], consume: [] };
const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
let S, TOOLS, realFetch;
const ENV_KEYS = ['DCHUB_API_BASE', 'DCHUB_INTERNAL_KEY', 'DCHUB_QUOTA_HINT'];
const prevEnv = {};

beforeAll(async () => {
  for (const k of ENV_KEYS) prevEnv[k] = process.env[k];
  process.env.DCHUB_INTERNAL_KEY = SECRET;
  process.env.DCHUB_QUOTA_HINT = '1';   // on in production (the live envelope carries quota); read at load
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input && input.url ? input.url : input);
    if (!url.startsWith(BASE)) throw new Error('network fence: ' + url);
    const p = new URL(url).pathname;
    let body = {}; try { body = JSON.parse((init && init.body) || '{}'); } catch { body = {}; }
    if (p === '/api/v1/mcp/track') { writes.track.push(body); return json({ ok: true }); }
    if (p === '/api/v1/mcp/full-cap/consume') { writes.consume.push(body); return json({ ok: false }); }
    if (p === '/api/v1/mcp/full-cap/peek') return json({ ok: false });
    if (p.startsWith('/api/v1/mcp/credits/balance')) return json({ credits: 0, had_pack: false });
    if (p === '/api/v1/mcp/should-mint-claim') return json({ should_mint: false });
    if (p.startsWith('/api/v1/grid/intelligence/')) return json(structuredClone(GI));
    if (p.startsWith('/api/v1/interconnection-queue/')) return json(structuredClone(QUEUE));
    if (p.startsWith('/api/v1/energy/')) return json(structuredClone(ENERGY));
    return json({});
  };
  process.env.DCHUB_API_BASE = BASE;
  S = await import('../server.mjs');
  TOOLS = S.createServer()._registeredTools;
}, 60_000);
afterAll(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV_KEYS) { if (prevEnv[k] === undefined) delete process.env[k]; else process.env[k] = prevEnv[k]; }
});
afterEach(() => { delete process.env.DCHUB_KEYLESS_FIRST_FULL; delete process.env.DCHUB_KEYLESS_FIRST_FULL_CAP; delete process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY; });

// A seat as the /mcp handler builds it for a keyless call: platform from the resolver, the raw clientInfo
// name, the UA. In the CONTROL arm of the human-line experiment so answers compare byte for byte.
let n = 0;
function seat({ name = null, ua, ip, ...over }) {
  n += 1;
  while (assignArm({ sessionId: `sess-kffe-${n}`, eligible: true }) !== ARM_CONTROL) n += 1;
  const body = name ? { method: 'initialize', params: { clientInfo: { name } } } : {};
  return { tier: 'free', platform: S._resolvePlatform(body, ua, '', null), client_name_raw: name, user_agent: ua,
    client_ip: ip, session_id: `sess-kffe-${n}`, ...over };
}
async function call(name, s, args = ARGS[name]) {
  const T = TOOLS[name];
  const parsed = await T.inputSchema.safeParseAsync(args);
  if (!parsed.success) throw new Error(`zod rejected ${name}: ${JSON.stringify(parsed.error.issues)}`);
  return S._ctxALS.run(s, () => T.handler(parsed.data, { signal: new AbortController().signal }));
}
function head(r) {
  const t = (r.content || [])[0]?.text || '';
  try { return JSON.parse(t); } catch { /* fallthrough */ }
  try { return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { return null; }
}
const isFirstFull = (r) => !!(r.structuredContent?.first_full_answer || head(r)?.first_full_answer);
const quotaOf = (r) => r.structuredContent?.quota || head(r)?.quota || null;
const kffId = (ip) => F.KEYLESS_FIRST_FULL_ID_PREFIX + 'ip-' + createHash('sha256').update(ip).digest('hex');
const kffConsumes = (ip) => writes.consume.filter((w) => w.identity === kffId(ip));
const settle = () => new Promise((r) => setTimeout(r, 25));
const PLAN_OR_PRICE = /\b(Developer|Pro|Starter|Enterprise|Founding)\b|\$\s?\d|\/mo\b/;

// The lane's own caller rule, as server.mjs _keylessFirstFullSeat hands it to the lib.
const laneCaller = (c) => keylessCallerSeat(c, { isBot: S.isBotOrInternalCtxForSiteLane,
  isQa: (x) => S._isQaCaller(x) || x.qa_header === true || !!S._selfTestTelemetryTag(x) });
const LANE_TOOLS_BEFORE = ['get_grid_intelligence', 'get_interconnection_queue', 'get_energy_prices'];


// Owner 2026-11-30 ("Energy first answer back"): DCHUB_KEYLESS_FIRST_FULL_ENERGY=1 gives a keyless caller ONE full
// answer per energy tool per IP and per session per UTC day, then the preview. Off: byte-for-byte today's path.
const UA = 'Mozilla/5.0 (Macintosh) cursor/1.0';
const DIRECT = ['get_grid_intelligence', 'get_interconnection_queue', 'get_energy_prices', 'get_grid_data'];
const bodyText = (r) => (r.content || []).map((b) => b.text || '').join('\n');

describe('energy first full answer: flag ON', () => {
  DIRECT.forEach((tool, i) => {
    it(`${tool}: call 1 is the first full answer and is charged; call 2 (same IP) is the preview`, async () => {
      process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY = '1';
      const ip = `198.18.90.${i + 1}`;
      expect(S._keylessFirstFullSeat(tool, seat({ name: 'cursor', ua: UA, ip }))).toBe('charge');
      const r1 = await call(tool, seat({ name: 'cursor', ua: UA, ip }));
      expect(r1.isError, bodyText(r1).slice(0, 400)).not.toBe(true);
      expect(isFirstFull(r1), bodyText(r1).slice(0, 600)).toBe(true);
      expect(r1.structuredContent?.preview_is_partial === true).toBe(false);
      expect(bodyText(r1)).not.toMatch(/PARTIAL preview/);
      await settle();
      expect(kffConsumes(ip).map((w) => w.tool || w.bucket)).toContain(tool);
      const r2 = await call(tool, seat({ name: 'cursor', ua: UA, ip }));
      expect(isFirstFull(r2)).toBe(false);
    });
  });
  it('a keyed free-class caller still gets no first full answer (paid-full-only holds for keys)', () => {
    process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY = '1';
    for (const t of DIRECT) expect(S._keylessFirstFullSeat(t, seat({ name: 'cursor', ua: UA, ip: '198.18.91.1', api_key: 'dch_live_x' }))).toBeNull();
  });
  it('QA and our own callers stay refused', () => {
    process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY = '1';
    expect(S._keylessFirstFullSeat('get_grid_intelligence', seat({ ua: 'curl/8.4.0 dchub-qa-readonly', ip: '198.18.91.2' }))).toBeNull();
    expect(S._keylessFirstFullSeat('get_grid_intelligence', seat({ name: 'dchub-sweep-test', ua: 'node', ip: '198.18.91.3' }))).toBeNull();
  });
  it('the lane lists the five energy tools; a non-energy paid-only tool stays out', () => {
    process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY = '1';
    expect([...F.keylessFirstFullTools()]).toEqual(['execute_plan', 'get_grid_intelligence', 'get_interconnection_queue', 'get_grid_data', 'get_energy_prices']);
    expect(S._keylessFirstFullSeat('rank_markets', seat({ name: 'cursor', ua: UA, ip: '198.18.91.4' }))).toBeNull();
  });
  it('execute_plan: a keyless caller holds the charge seat; its loopback steps run at full depth', () => {
    process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY = '1';
    expect(S._keylessFirstFullSeat('execute_plan', seat({ name: 'cursor', ua: UA, ip: '198.18.91.6' }))).toBe('charge');
    const step = { loopback_step: true, plan_first_full: true };
    expect(F.planStepSeat('get_grid_intelligence', step, {})).toBe('step');
    delete process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY;
    expect(F.planStepSeat('get_grid_intelligence', step, {})).toBeNull();
  });
  it('DCHUB_KEYLESS_FIRST_FULL=0 still switches the whole lane off', () => {
    process.env.DCHUB_KEYLESS_FIRST_FULL_ENERGY = '1'; process.env.DCHUB_KEYLESS_FIRST_FULL = '0';
    expect(S._keylessFirstFullSeat('get_grid_intelligence', seat({ name: 'cursor', ua: UA, ip: '198.18.91.5' }))).toBeNull();
  });
});

describe('energy first full answer: flag OFF (default) is today\'s path', () => {
  DIRECT.forEach((tool, i) => {
    it(`${tool}: no seat, no first full answer, nothing charged`, async () => {
      const ip = `198.18.92.${i + 1}`;
      expect(S._keylessFirstFullSeat(tool, seat({ name: 'cursor', ua: UA, ip }))).toBeNull();
      const r = await call(tool, seat({ name: 'cursor', ua: UA, ip }));
      expect(isFirstFull(r)).toBe(false);
      await settle();
      expect(kffConsumes(ip)).toEqual([]);
    });
  });
});
