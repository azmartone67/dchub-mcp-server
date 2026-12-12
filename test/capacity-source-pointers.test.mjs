// ── Capacity Source distribution layer: dormant until listings exist ─────────
//
// Production has no listings, and GET /api/v1/listings/summary is not deployed
// yet (it 404s). Everything this layer builds must say NOTHING until that
// summary reports live listings, and must turn itself on when it does:
//   1. the summary client: states, TTL, stale-while-revalidate, the 2 s
//      timeout, and that a tool result never waits on it (fake timers);
//   2. pointers on tool results: dormant says nothing, live points only where
//      the call matches, and the placement survives each tool's outputSchema;
//   3. the session instructions: byte-identical unless live;
//   4. planner routing for buy/lease intents;
//   5. the find_capacity prompt;
//   6. the ecosystem-sync paste line;
//   7. the kill switch, across all of the above.
// Every network answer below is a fixture; nothing leaves loopback.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import * as L from '../lib/capacity-source-summary.mjs';
import { pasteLine, attachCapacity } from '../scripts/ecosystem-sync.mjs';
import { CAPACITY_BLURB, CAPACITY_LIVE_POINTER, capacityInventoryViolations } from '../lib/capacity-source-summary.mjs';
import { keyToolPointerText as _listedKeyName } from '../lib/key-tool-name.mjs';   // 2026-11-17: served text names get_api_key
// This file exercises the free-tier gate on markets (Northern Virginia, Dallas, Houston, Santa Clara)
// that the top-20-metros decision (owner 2026-10-20, lib/top-metros.mjs) now opens to every caller.
// The gate still applies to every other market, so it is tested here with that decision switched
// off; the open top-20 behaviour is pinned in test/agent-qa-a-signals-metros.test.mjs.
process.env.DCHUB_TOP_METROS_FREE = '0';

const BASE = 'http://127.0.0.1:1';
const SUMMARY = '/api/v1/listings/summary';
const KILL = 'DCHUB_CAPACITY_POINTERS';

// ── fixtures in the summary contract's shape ─────────────────────────────────
const market = (name, state, count, mw, types = ['powered_shell']) =>
  ({ market: name, state, country: 'US', count, mw, delivery_types: types });
const LIVE = {
  ok: true, program_status: 'live', live_count: 3, total_mw: 120,
  latest_updated_at: '2026-09-20T14:00:00+00:00', generated_at: '2026-09-21T00:00:00+00:00',
  markets: [market('Dallas', 'TX', 2, 80, ['powered_shell', 'turnkey']), market('Phoenix', 'AZ', 1, 40, ['land'])],
  delivery_types: { powered_shell: 1, turnkey: 1, land: 1 },
};
const ZERO = {
  ok: true, program_status: 'upcoming', live_count: 0, total_mw: 0, latest_updated_at: null,
  generated_at: '2026-09-21T00:00:00+00:00', markets: [], delivery_types: {},
};
// Inconsistent ON PURPOSE: markets are listed while live_count says 0. The
// dormancy guard must hold on live_count itself, not on an empty markets array
// that would make "nothing matched" true for an unrelated reason.
const ZERO_WITH_MARKETS = { ...LIVE, program_status: 'upcoming', live_count: 0 };
const CLAUSE = '3 live listings, 120 MW across Dallas and Phoenix, updated 2026-09-20';

const rankRow = (rank, slug, state, mw) => ({
  rank, market: slug, metro_slug: slug.replace(/-[a-z]{2}$/, ''), city: slug, state, country: 'US',
  total_mw: mw, facility_count: 10, operator_count: 5, value: `10 fac / ${mw} MW / 5 ops`,
});
const RANK_MATCH = { criteria: 'best_overall', region: 'us', result_count: 3,
  results: [rankRow(1, 'dallas-tx', 'TX', 1268), rankRow(2, 'phoenix-az', 'AZ', 807), rankRow(3, 'chicago-il', 'IL', 923)] };
const RANK_NO_MATCH = { criteria: 'best_overall', region: 'us', result_count: 2,
  results: [rankRow(1, 'chicago-il', 'IL', 923), rankRow(2, 'reno-nv', 'NV', 402)] };

// The calls a live Dallas + Phoenix inventory must point from, and what each
// pointer must say.
const MATCHING = [
  ['find_sites', { state: 'TX' }, { live_listings: 2, mw: 80, args: { market: 'Dallas', state: 'TX' } }],
  ['site_selection_canvas', { capacity_mw: 100, region: 'AZ' }, { live_listings: 1, mw: 40, args: { market: 'Phoenix', state: 'AZ', min_mw: 100 } }],
  ['rank_markets', {}, { live_listings: 3, mw: 120, args: {} }],
  ['get_market_intel', { market: 'dallas' }, { live_listings: 2, mw: 80, args: { market: 'Dallas', state: 'TX' } }],
  ['analyze_site', { lat: 32.78, lon: -96.8, state: 'TX', capacity_mw: 50 }, { live_listings: 2, mw: 80, args: { market: 'Dallas', state: 'TX', min_mw: 50 } }],
  ['get_market_context', { market: 'phoenix' }, { live_listings: 1, mw: 40, args: { market: 'Phoenix', state: 'AZ' } }],
];
// The same tools about places with no live listing.
const NOT_MATCHING = [
  ['find_sites', { state: 'OH' }],
  ['site_selection_canvas', { capacity_mw: 100, region: 'ERCOT' }],
  ['rank_markets', {}, RANK_NO_MATCH],
  ['get_market_intel', { market: 'northern-virginia' }],
  ['analyze_site', { lat: 39.04, lon: -77.48, state: 'VA' }],
  // ★2026-09-16: was { market: 'dallas-fort-worth' }, which is no longer a
  // different place — a leading metro token now matches, so a call about the
  // Dallas-Fort Worth metro DOES point at the Dallas listing, on purpose. The
  // two replacements are the cases that must still come back empty: a metro
  // whose name merely CONTAINS this one, and a two-letter state tail that
  // disagrees with the listing's state.
  ['get_market_context', { market: 'north-dallas' }],
  ['get_market_context', { market: 'dallas-az' }],
];

// ── a stubbed network that records every call ────────────────────────────────
let S, TOOLS, realFetch;
let calls = [];
let summaryAnswer = null;         // null -> 404, which is production today
let rankPayload = RANK_MATCH;
let sitesStatus = 200;            // find_sites' backend status
const json = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

beforeAll(async () => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input && input.url ? input.url : input);
    let pathname = '';
    try { pathname = new URL(url).pathname; } catch { /* not a URL */ }
    calls.push({ url, pathname, headers: init.headers || {} });
    if (pathname === SUMMARY) return summaryAnswer ? summaryAnswer() : json(404, { ok: false, error: 'not_found' });
    // The seat is a Pro account: validate answers it with its plan on record (a null plan reads as
    // no plan on record, which fails closed since 2026-10-05).
    if (pathname === '/api/v1/keys/validate') return json(200, { valid: true, tier: 'paid', developer_id: 'dev_cap_ptr', email: null, tier_detail: { users_plan: 'pro' } });
    if (pathname === '/api/v1/mcp/tools/rank_markets') return json(200, rankPayload);
    if (pathname === '/api/v1/sites/find' && sitesStatus !== 200) {
      return json(sitesStatus, { ok: false, detail: 'upstream fixture failure' });
    }
    return json(200, { ok: true, success: true });   // tool backends, telemetry, heartbeats
  };
  // server.mjs captures API_BASE at module evaluation; restore right after.
  const prev = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = BASE;
  S = await import('../server.mjs');
  if (prev === undefined) delete process.env.DCHUB_API_BASE;
  else process.env.DCHUB_API_BASE = prev;
  TOOLS = S.createServer()._registeredTools;
}, 60_000);

afterAll(() => { globalThis.fetch = realFetch; });
beforeEach(() => {
  calls = []; summaryAnswer = null; rankPayload = RANK_MATCH; sitesStatus = 200;
  delete process.env[KILL];
  S._capacitySummary.reset();
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env[KILL];
  S._capacitySummary.reset();
});

const SEAT = {
  api_key: 'dch_live_capacity_pointer_test', tier: 'pro', platform: 'claude',
  client_name_raw: 'claude-ai', session_id: 'sess-capacity-pointer', client_ip: '203.0.113.9',
};
async function call(name, args, seat = SEAT) {
  const T = TOOLS[name];
  const parsed = await T.inputSchema.safeParseAsync(args);
  if (!parsed.success) throw new Error(`zod rejected ${name}: ${JSON.stringify(parsed.error.issues)}`);
  return S._ctxALS.run(seat, () => T.handler(parsed.data, { signal: new AbortController().signal }));
}
async function connect(srv) {
  const client = new Client({ name: 'capacity-pointer-test', version: '0' });
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await Promise.all([srv.connect(serverT), client.connect(clientT)]);
  return client;
}
const pointerOf = (r) => (r && r.structuredContent && r.structuredContent.capacity_source)
  || (r && r._meta && r._meta['cloud.dchub/capacity_source']) || null;
const pointerLines = (r) => (r.content || [])
  .filter((c) => typeof c.text === 'string' && c.text.startsWith('Capacity Source:'));
const summaryCalls = () => calls.filter((c) => c.pathname === SUMMARY);
// The summary arrives the way production reads it: through callAPI.
async function withSummary(body, status = 200) {
  summaryAnswer = () => json(status, body);
  S._capacitySummary.arm();
  await S._capacitySummary.refresh();
  S._capacitySummary.disarm();
}
// Capacity handoff item 1 (owner-approved 2026-11-10): an UNKNOWN summary says nothing; a KNOWN
// dormant one (live_count 0) now carries the bridge block with a zero count and the register call.
const UNKNOWN = [
  ['summary 404 (route not deployed)', () => withSummary({ ok: false, error: 'not_found' }, 404)],
  ['a 200 whose body is off-contract', () => withSummary({ ok: true, live_count: '3', markets: LIVE.markets })],
  ['nothing cached yet', async () => {}],
];
const DORMANT = [
  ['live_count 0, no markets', () => withSummary(ZERO)],
  ['live_count 0 while markets are listed', () => withSummary(ZERO_WITH_MARKETS)],
];
// A schema that accepts everything the envelope does EXCEPT the pointer key.
const refusing = () => S._OUTPUT_ENVELOPE.superRefine((v, ctx) => {
  if (v && Object.prototype.hasOwnProperty.call(v, 'capacity_source')) {
    ctx.addIssue({ code: 'custom', message: 'capacity_source is not a key this schema declares' });
  }
});

// ── 1. the summary client ────────────────────────────────────────────────────
describe('summary client', () => {
  it('validates the body; anything off-contract is unknown', () => {
    expect(L.normalizeCapacitySummary(LIVE)).toMatchObject({ live_count: 3, total_mw: 120 });
    for (const bad of [null, [], { ...LIVE, ok: false }, { ...LIVE, ok: 'true' }, { ...LIVE, live_count: '3' },
      { ...LIVE, live_count: -1 }, { ...LIVE, live_count: 2.5 }]) {
      expect(L.normalizeCapacitySummary(bad), JSON.stringify(bad)).toBeNull();
    }
    const n = L.normalizeCapacitySummary({ ...LIVE, markets: [...LIVE.markets, null, { market: '', count: 1 }, { market: 'X', count: '2' }] });
    expect(n.markets.map((m) => m.market)).toEqual(['Dallas', 'Phoenix']);
  });

  it('reads the listings summary through callAPI, outside the caller\'s context', async () => {
    summaryAnswer = () => json(200, LIVE);
    S._capacitySummary.arm();
    await S._ctxALS.run(SEAT, async () => { S._capacitySummary.peek(); await S._capacitySummary.refresh(); });
    const sc = summaryCalls();
    expect(sc).toHaveLength(1);
    expect(sc[0].url.startsWith(`${BASE}${SUMMARY}`)).toBe(true);
    expect(sc[0].headers['X-API-Key']).toBeUndefined();
    expect(sc[0].headers['X-MCP-Session']).toBeUndefined();
    expect(L.isCapacityLive(S._capacitySummary.peek())).toBe(true);
    // Control: a tool call in the same seat DOES forward the key, so the
    // absence above is the context exit, not a stub that drops headers.
    calls = [];
    S._capacitySummary.disarm();
    await call('find_sites', { state: 'TX' });
    const own = calls.find((c) => c.pathname === '/api/v1/sites/find');
    expect(own && own.headers['X-API-Key']).toBe(SEAT.api_key);
  });

  it('an unarmed cache (a module import, a test) never fetches', async () => {
    expect(S._capacitySummary.peek()).toBeNull();
    await call('find_sites', { state: 'TX' });
    expect(S.createServer().server._instructions).toBe(_listedKeyName(S._INSTRUCTIONS_LEAN));
    expect(summaryCalls()).toHaveLength(0);
  });

  it('5 min TTL, stale-while-revalidate, single-flight, and a stale bound', async () => {
    let t = 1_000_000;
    let n = 0;
    let body = LIVE;
    const c = L.createCapacitySummaryCache({
      fetchSummary: async () => { n += 1; return { http_status: 200, body }; },
      now: () => t, enabled: () => true,
    });
    c.arm();
    expect(c.peek()).toBeNull();                    // cold: nothing, one read started
    expect(n).toBe(1);
    await c.refresh();                              // joins the read in flight
    expect(n).toBe(1);
    expect(c.peek().live_count).toBe(3);
    t += L.CAPACITY_SUMMARY_TTL_MS - 1;
    expect(c.peek().live_count).toBe(3);            // fresh: no read
    expect(n).toBe(1);
    t += 1;
    body = ZERO;
    expect(c.peek().live_count).toBe(3);            // stale is served...
    expect(n).toBe(2);                              // ...while one refresh runs
    expect(c.peek().live_count).toBe(3);
    expect(n).toBe(2);                              // single-flight
    await c.refresh();
    expect(c.peek().live_count).toBe(0);
    c.disarm();
    t += L.CAPACITY_SUMMARY_MAX_STALE_MS + 1;
    expect(c.peek()).toBeNull();                    // too old to speak for
  });

  it('any non-200, a thrown read or a bad body replaces a good value with unknown', async () => {
    let res;
    const c = L.createCapacitySummaryCache({ fetchSummary: async () => {
      if (res instanceof Error) throw res;
      return res;
    }, enabled: () => true });
    for (const bad of [{ http_status: 404, body: { ok: false } }, { http_status: 500, body: LIVE },
      { http_status: 0, body: null }, new Error('boom'), { http_status: 200, body: { ok: true } }]) {
      res = { http_status: 200, body: LIVE };
      await c.refresh();
      expect(L.isCapacityLive(c.peek())).toBe(true);
      res = bad;
      await c.refresh();
      expect(c.peek(), String(bad && (bad.http_status ?? bad.message))).toBeNull();
      expect(c.state().status).toBe('unknown');
    }
  });

  it('a cold cache never makes a result wait: the call returns while the read is pending', async () => {
    summaryAnswer = () => new Promise(() => {});    // never answers
    S._capacitySummary.arm();
    const r = await call('find_sites', { state: 'TX' });
    expect(r.isError).toBeFalsy();
    expect(pointerOf(r)).toBeNull();
    expect(summaryCalls()).toHaveLength(1);
    expect(S._capacitySummary.state().inflight).toBe(true);
  });

  it('fake timers: a slow summary never delays a result, and the read gives up at 2 s', async () => {
    vi.useFakeTimers();
    let release;
    summaryAnswer = () => new Promise((resolve) => { release = resolve; });
    S._capacitySummary.arm();
    const base = { content: [{ type: 'text', text: '{"ok":true}' }], structuredContent: { ok: true } };
    // Synchronous: the result is back before any timer or microtask can run,
    // while the summary read it started is still pending.
    const out = S._withCapacityPointer(base, 'find_sites', { state: 'TX' }, S._OUTPUT_ENVELOPE);
    expect(out).toBe(base);
    expect(out && typeof out.then).toBe('undefined');
    expect(summaryCalls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(L.CAPACITY_SUMMARY_TIMEOUT_MS - 1);
    expect(S._capacitySummary.state().inflight).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(S._capacitySummary.state()).toMatchObject({ status: 'unknown', inflight: false });
    release(json(200, LIVE));                      // a late answer does not revive it
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(S._capacitySummary.state().status).toBe('unknown');
    expect(S._capacitySummary.peek()).toBeNull();
  });
});

// ── 2. pointers on tool results ──────────────────────────────────────────────
describe('pointers on tool results', () => {
  it('every siting tool description carries the one Next: sentence once, price- and plan-free', () => {
    expect([...S.CAPACITY_NEXT_TOOLS].sort()).toEqual(['ai_capacity_index', 'analyze_site', 'compare_sites',
      'find_sites', 'get_market_dcpi_rank', 'get_market_intel', 'rank_markets', 'site_selection_canvas']);
    for (const n of S.CAPACITY_NEXT_TOOLS) {
      const d = TOOLS[n] && TOOLS[n].description;
      expect(d, n).toBeTruthy();
      expect(d.split(S.CAPACITY_NEXT_SENTENCE).length - 1, `${n}: once`).toBe(1);
    }
    expect(S.CAPACITY_NEXT_SENTENCE).toMatch(/source_capacity/);
    expect(S.CAPACITY_NEXT_SENTENCE).toMatch(/request_capacity_intro/);
    expect(S.CAPACITY_NEXT_SENTENCE).not.toMatch(/\$|\bpro\b|starter|enterprise|plan\b/i);
  });

  // Energy first (owner 2026-11-11, item 3): the six grid / queue tools joined the nine siting tools.
  it('the pointer set is exactly the nine siting tools plus the six grid / queue tools, all registered', () => {
    expect([...S._CAPACITY_POINTER_TOOLS].sort()).toEqual(
      ['ai_capacity_index', 'analyze_site', 'compare_isos', 'compare_sites', 'find_sites', 'get_grid_data',
        'get_grid_intelligence', 'get_interconnection_queue', 'get_market_context',
        'get_market_dcpi_rank', 'get_market_intel', 'get_power_availability_timeline', 'get_refined_queue',
        'rank_markets', 'site_selection_canvas']);
    expect([...S._GRID_CROSS_TOOLS].every((t) => S._CAPACITY_POINTER_TOOLS.has(t))).toBe(true);
    for (const n of S._CAPACITY_POINTER_TOOLS) expect(TOOLS[n], `${n} is not registered`).toBeTruthy();
  });

  for (const [label, arrange] of UNKNOWN) {
    it(`unknown, ${label}: no block and no line on any matching call`, async () => {
      await arrange();
      for (const [name, args] of MATCHING) {
        rankPayload = RANK_MATCH;
        const r = await call(name, args);
        expect(r.isError, `${name}: ${JSON.stringify(r.content).slice(0, 300)}`).toBeFalsy();
        expect(pointerOf(r), name).toBeNull();
        expect(pointerLines(r), name).toEqual([]);
      }
    });
  }

  it('live: every matching call carries the block in structuredContent plus one text line', async () => {
    await withSummary(LIVE);
    for (const [name, args, want] of MATCHING) {
      rankPayload = RANK_MATCH;
      const r = await call(name, args);
      expect(r.isError, `${name}: ${JSON.stringify(r.content).slice(0, 300)}`).toBeFalsy();
      const b = r.structuredContent && r.structuredContent.capacity_source;
      expect(b, `${name}: no capacity_source in structuredContent`).toBeTruthy();
      expect(b.live_listings, name).toBe(want.live_listings);
      expect(b.mw, name).toBe(want.mw);
      expect(b.markets.length, name).toBeGreaterThan(0);
      expect(b.next_step, name).toEqual({ tool: 'source_capacity', args: want.args });
      expect(b.note, name).toBe(L.CAPACITY_POINTER_NOTE);
      expect(pointerLines(r), name).toHaveLength(1);
      expect(pointerLines(r)[0].text, name).toContain('`source_capacity');
    }
  });

  it('live: calls about other places get a zero count and the register call, never a pointer', async () => {
    await withSummary(LIVE);
    for (const [name, args, payload] of NOT_MATCHING) {
      rankPayload = payload || RANK_MATCH;
      const r = await call(name, args);
      expect(r.isError, name).toBeFalsy();
      const b = pointerOf(r);
      if (b) {   // a call that names no place (canvas region=ERCOT) carries nothing at all
        expect(b.live_listings_matching, `${name} ${JSON.stringify(args)}`).toBe(0);
        expect(b.register_call.tool, name).toBe('request_capacity_intro');
        expect(b.markets, name).toBeUndefined();
      }
      expect(pointerLines(r).filter((c) => /live listings?,/.test(c.text)), name).toEqual([]);
    }
  });

  for (const [label, arrange] of DORMANT) {
    it(`dormant, ${label}: a zero-count bridge block; a text line only on a sized ask`, async () => {
      await arrange();
      for (const [name, args] of MATCHING) {
        rankPayload = RANK_MATCH;
        const r = await call(name, args);
        expect(r.isError, `${name}: ${JSON.stringify(r.content).slice(0, 300)}`).toBeFalsy();
        const b = pointerOf(r);
        expect(b, name).toBeTruthy();
        expect(b.live_listings_matching, name).toBe(0);
        expect(b.browse_call.tool, name).toBe('source_capacity');
        expect(b.register_call, name).toMatchObject({ tool: 'request_capacity_intro', arguments: {} });
        expect(b.url, name).toBe('https://dchub.cloud/listings');
        expect(b.note, name).toBe(L.CAPACITY_ZERO_NOTE);
        expect(b.live_listings, name).toBeUndefined();
        const lines = pointerLines(r);
        if (args.capacity_mw) {
          expect(lines, name).toHaveLength(1);
          expect(lines[0].text, name).toContain('`request_capacity_intro`');
          expect(lines[0].text, name).not.toMatch(/\d+ live listing/);
        } else {
          expect(lines, name).toEqual([]);
        }
      }
    });
  }

  it('acceptance: keyless-shaped canvas capacity_mw=50 region=AZ while dormant returns 0 + register + next_call', async () => {
    await withSummary(ZERO);
    const r = await call('site_selection_canvas', { capacity_mw: 50, region: 'AZ' });
    const b = pointerOf(r);
    expect(b).toMatchObject({ live_listings_matching: 0,
      browse_call: { tool: 'source_capacity', arguments: { state: 'AZ', min_mw: 50 } },
      register_call: { tool: 'request_capacity_intro' },
      next_call: { tool: 'source_capacity', arguments: { state: 'AZ', min_mw: 50 } } });
    // lib/next-call.mjs: the answer's own next_call names the inventory, not another ranking.
    const nc = r.structuredContent && r.structuredContent.next_call;
    if (nc) expect(nc).toMatchObject({ tool: 'source_capacity', arguments: { state: 'AZ', min_mw: 50 } });
  });

  it('live: a matching call carries live_listings_matching equal to the pointer count', async () => {
    await withSummary(LIVE);
    for (const [name, args, want] of MATCHING) {
      rankPayload = RANK_MATCH;
      const b = pointerOf(await call(name, args));
      expect(b.live_listings_matching, name).toBe(want.live_listings);
      expect(b.register_call.tool, name).toBe('request_capacity_intro');
    }
  });

  it('live: a tool outside the set, an error, or a lean platform never carries it', async () => {
    await withSummary(LIVE);
    const ok = { content: [{ type: 'text', text: '{}' }], structuredContent: { _entity: 'response' } };
    // control: the same object DOES get a pointer on a pointer tool
    expect(pointerOf(await S._withCapacityPointer(ok, 'find_sites', { state: 'TX' }, S._OUTPUT_ENVELOPE))).toBeTruthy();
    expect(await S._withCapacityPointer(ok, 'search_facilities', { state: 'TX' }, S._OUTPUT_ENVELOPE)).toBe(ok);
    // A FAILURE never carries one. The marker is the payload's mitigation
    // block, not isError — ★2026-09-16: this case used to be a bare
    // { ...ok, isError: true }, which is the shape of a SERVED preview or
    // paywall wall, not of a failure, and asserting it got nothing is what
    // kept the pointer off every gated response. See the gated-seat block.
    const err = { ...ok, isError: true,
      structuredContent: { _entity: 'response', error: 'API 500',
        _error_mitigation: { error_code: 'upstream_error' } } };
    expect(await S._withCapacityPointer(err, 'find_sites', { state: 'TX' }, S._OUTPUT_ENVELOPE)).toBe(err);
    const lean = await S._ctxALS.run({ ...SEAT, platform: 'chatgpt' },
      () => S._withCapacityPointer(ok, 'find_sites', { state: 'TX' }, S._OUTPUT_ENVELOPE));
    expect(lean).toBe(ok);
  });

  it('live: an upstream failure is flagged isError and never carries a pointer', async () => {
    await withSummary(LIVE);
    // Control: the same shape without the error markers DOES get a pointer.
    const ok = { content: [{ type: 'text', text: '{}' }], structuredContent: { _entity: 'response' } };
    expect(pointerOf(await S._withCapacityPointer(ok, 'find_sites', { state: 'TX' }, S._OUTPUT_ENVELOPE))).toBeTruthy();
    // Not yet flagged: _flagUpstreamError runs after the pointer step.
    const upstream = { content: [{ type: 'text', text: '{}' },],
      structuredContent: { error: 'API 503', _error_mitigation: { error_code: 'upstream_unavailable' } } };
    expect(await S._withCapacityPointer(upstream, 'find_sites', { state: 'TX' }, S._OUTPUT_ENVELOPE)).toBe(upstream);
    // Through the real dispatch chain: the backend fails, the result is flagged, no pointer.
    sitesStatus = 503;
    const r = await call('find_sites', { state: 'TX' });
    expect(r.isError, JSON.stringify(r.structuredContent).slice(0, 300)).toBe(true);
    expect(pointerOf(r)).toBeNull();
    expect(pointerLines(r)).toEqual([]);
  });

  it('the note is one sentence: a deal registration, contact exchanged only if the provider accepts', () => {
    const n = L.CAPACITY_POINTER_NOTE;
    expect(n.match(/[.!?](\s|$)/g)).toHaveLength(1);
    expect(n.endsWith('.')).toBe(true);
    expect(n).toContain('DC Hub deal registration');
    expect(n).toContain("the provider sees only your human's company name and requirement");
    expect(n).toContain('exchanged only if the provider accepts');
    // The 2026-09-14 flow is gone: DC Hub no longer introduces anyone up front.
    expect(n).not.toMatch(/makes the introduction|never shared/);
  });

  it('markets match exactly or on a LEADING metro token, never mid-name, and a disagreeing state is rejected', () => {
    // ★2026-09-16: 'dallas-fort-worth' MOVED from the reject list to the accept
    // list, deliberately. Equality-only matching left a call about "dallas"
    // pointing at nothing while live listings sat in "Dallas-Fort Worth" —
    // measured against the live summary that day — and "dallas" is the name
    // everything else uses (the DCPI market slug, execute_plan's own verdict
    // line). The rejects below are what keeps that from becoming a substring
    // match: 'dal' is a truncation, 'north-dallas' is a different metro whose
    // name merely contains this one, and 'dallas-az' is a two-letter STATE tail
    // that disagrees with the listing's state.
    const s = L.normalizeCapacitySummary(LIVE);
    const names = (q) => L.matchCapacityMarkets(s, q).map((m) => m.market);
    for (const id of ['Dallas', 'dallas', 'dallas-tx', 'Dallas, TX', 'dallas-fort-worth']) expect(names({ markets: [id] }), id).toEqual(['Dallas']);
    for (const id of ['dal', 'north-dallas', 'dallas-az']) expect(names({ markets: [id] }), id).toEqual([]);
    expect(names({ states: ['tx'] })).toEqual(['Dallas']);
    expect(names({ marketRows: [{ ids: ['phoenix'], state: 'TX' }] })).toEqual([]);
    expect(names({ marketRows: [{ ids: ['phoenix-az'], state: 'AZ' }] })).toEqual(['Phoenix']);
    const empty = L.normalizeCapacitySummary({ ...LIVE, markets: [market('Dallas', 'TX', 0, 0)] });
    expect(L.matchCapacityMarkets(empty, { states: ['TX'] })).toEqual([]);
  });
});

// ── outputSchema: a pointer must never kill a tool ────────────────────────────
// ── 2b. the GATED seats: a served preview, tease or wall keeps its pointer ───
//
// ★2026-09-16. Measured live, anonymous keyless https://dchub.cloud/mcp, with
// /api/v1/listings/summary reporting live_count 2 in Dallas-Fort Worth / TX:
//
//   get_market_context {market:"dallas"}                 -> pointer
//   find_sites         {state:"TX", min_voltage_kv:230}   -> pointer
//   analyze_site       {lat:32.78, lon:-96.80, state:"TX"}-> pointer
//   get_market_intel   {market:"dallas"}                  -> ABSENT, 0/9 calls
//
// Nothing about the tool, the arguments or the market matcher differed: the
// handler never renames `market`, and get_market_context reaches the same
// markets.push(a.market) branch with the same short name. What differed is the
// SEAT. get_market_intel is in PAID_ONLY_TOOLS, so the pro seat every other
// case in this file uses gets it in full, while a free or anonymous one is
// served a preview (isError = PREVIEW_ISERROR, r51) or a paywall wall
// (isError = _wallIsError(), r-wall-transport). Both DEFAULT to true, and
// _withCapacityPointer refused any truthy isError — so the tools that wall
// hardest dropped the pointer exactly when they walled.
//
// Every case in MATCHING already covered get_market_intel; all of them ran on
// SEAT, tier 'pro', so not one of them ever reached a gated branch. This block
// runs the SAME fixture list on the seats that gate, and asserts it really
// reached those branches rather than passing on six ungated answers.
describe('pointers on gated seats', () => {
  const ANON = { ...SEAT, api_key: null, tier: 'free', session_id: 'sess-capacity-anon' };
  const FREE = { ...SEAT, api_key: 'dch_live_capacity_free_seat', tier: 'free', session_id: 'sess-capacity-free' };

  for (const [label, seat] of [['anonymous', ANON], ['free keyed', FREE]]) {
    it(`live, ${label}: every matching call still carries the block and one line`, async () => {
      await withSummary(LIVE);
      let gated = 0;
      for (const [name, args, want] of MATCHING) {
        const r = await call(name, args, seat);
        const why = `${name} @ ${label}: ` + JSON.stringify(r.structuredContent).slice(0, 400);
        const block = pointerOf(r);
        expect(block, why).toBeTruthy();
        expect(block.live_listings, why).toBe(want.live_listings);
        expect(block.mw, why).toBe(want.mw);
        expect(block.next_step, why).toEqual({ tool: 'source_capacity', args: want.args });
        expect(pointerLines(r), why).toHaveLength(1);
        if (r.isError) gated += 1;
      }
      // ★ NOT decoration. Without this the whole block passes vacuously the day
      // the gate stops firing on these seats — six ungated answers carrying a
      // pointer proves nothing about the branch this guard exists for.
      expect(gated, `no ${label} call reached a gated isError branch; this guard tested nothing`)
        .toBeGreaterThan(0);
    });
  }

  it('the reported case, by name: anonymous get_market_intel points at Dallas', async () => {
    await withSummary(LIVE);
    const r = await call('get_market_intel', { market: 'dallas' }, ANON);
    const why = JSON.stringify(r.structuredContent).slice(0, 400);
    // The branch this is about: PAID_ONLY_TOOLS gates an anonymous seat, so the
    // served envelope carries an explicit isError. Asserted, not assumed — if
    // this tool ever stops gating here, the case below stops being a regression
    // test and must be rewritten rather than left passing.
    expect(r.isError, `expected a gated envelope, got an ungated answer: ${why}`).toBe(true);
    expect(pointerOf(r), why).toMatchObject({ live_listings: 2, mw: 80 });
    expect(pointerLines(r), why).toHaveLength(1);
  });

  // The two paywall walls need backend credit/gate state this harness does not
  // fake, so they are pinned at the unit level, in the exact shape server.mjs
  // returns them: prose, isError from _wallIsError(), and an sc with
  // for_your_human and NO mitigation block.
  it('a paywall wall is a served answer, not a failure: it keeps the pointer', async () => {
    await withSummary(LIVE);
    const wall = {
      content: [{ type: 'text', text: '🔒 You have used DC Hub free allowance' }],
      isError: true,
      structuredContent: { error: 'metered_over_threshold', tool: 'get_market_intel',
        current_tier: 'free', next_tool: 'unlock_more_data',
        for_your_human: { url: 'https://dchub.cloud/relay/abc' } },
    };
    expect(S._isFailureEnvelope(wall)).toBe(false);
    const out = await S._withCapacityPointer(wall, 'get_market_intel', { market: 'dallas' }, S._OUTPUT_ENVELOPE);
    expect(pointerOf(out)).toMatchObject({ live_listings: 2, mw: 80 });
    expect(pointerLines(out)).toHaveLength(1);
    // and the wall's own transport is untouched
    expect(out.isError).toBe(true);
  });

  it('both failure families still get nothing, on the same gated seat', async () => {
    await withSummary(LIVE);
    // upstream 4xx/5xx — _upstreamError's markers
    const upstream = { content: [{ type: 'text', text: '{}' }], isError: true,
      structuredContent: { error: 'API 503', _error_mitigation: { error_code: 'upstream_unavailable' } } };
    expect(S._isFailureEnvelope(upstream)).toBe(true);
    expect(await S._withCapacityPointer(upstream, 'get_market_intel', { market: 'dallas' }, S._OUTPUT_ENVELOPE))
      .toBe(upstream);
    // a LOCAL refusal — lib/error-envelope.mjs writes the same block
    const local = { content: [{ type: 'text', text: '{}' }], isError: true,
      structuredContent: { error: 'missing_coordinates',
        _error_mitigation: { error_code: 'missing_coordinates', severity: 'parameter_adjustment' } } };
    expect(S._isFailureEnvelope(local)).toBe(true);
    expect(await S._withCapacityPointer(local, 'analyze_site', { state: 'TX' }, S._OUTPUT_ENVELOPE))
      .toBe(local);
  });
});

describe('outputSchema', () => {
  it('control: the SDK really answers -32602 when structuredContent has a key its schema refuses', async () => {
    const srv = new McpServer({ name: 'probe', version: '0' });
    srv.registerTool('probe', { description: 'probe', inputSchema: {}, outputSchema: refusing() },
      async () => ({ content: [{ type: 'text', text: '{}' }], structuredContent: { capacity_source: { live_listings: 1 } } }));
    const client = await connect(srv);
    const out = await client.callTool({ name: 'probe', arguments: {} }).then((r) => ({ r }), (e) => ({ e }));
    const msg = out.e ? String(out.e.message) : (out.r.isError ? JSON.stringify(out.r.content) : '');
    expect(msg).toMatch(/-32602|Output validation error/);
  });

  it('served outputSchemas of the six tools do not forbid extra keys', async () => {
    const { tools } = await (await connect(S.createServer())).listTools();
    for (const n of S._CAPACITY_POINTER_TOOLS) {
      const t = tools.find((x) => x.name === n);
      expect(t, n).toBeTruthy();
      expect(t.outputSchema && t.outputSchema.type, n).toBe('object');
      expect(t.outputSchema.additionalProperties, n).not.toBe(false);
    }
  });

  it('every touched tool: the live result, pointer included, passes its registered outputSchema over the SDK', async () => {
    await withSummary(LIVE);
    const client = await connect(S.createServer());
    for (const [name, args] of MATCHING) {
      rankPayload = RANK_MATCH;
      const out = await S._ctxALS.run(SEAT, () => client.callTool({ name, arguments: args }))
        .then((r) => ({ r }), (e) => ({ e }));
      expect(out.e, `${name}: ${out.e}`).toBeUndefined();
      expect(out.r.isError, `${name}: ${JSON.stringify(out.r.content).slice(0, 300)}`).toBeFalsy();
      expect(out.r.structuredContent.capacity_source, name).toBeTruthy();
      const v = await TOOLS[name].outputSchema.safeParseAsync(out.r.structuredContent);
      expect(v.success, `${name}: ${JSON.stringify(v.error && v.error.issues)}`).toBe(true);
    }
  });

  it('a tool whose schema refuses the key still answers, with the pointer in _meta', async () => {
    await withSummary(LIVE);
    const had = Object.prototype.hasOwnProperty.call(S._TOOL_OUTPUT_SCHEMAS, 'find_sites');
    const saved = S._TOOL_OUTPUT_SCHEMAS.find_sites;
    S._TOOL_OUTPUT_SCHEMAS.find_sites = refusing();
    try {
      const client = await connect(S.createServer());
      const out = await S._ctxALS.run(SEAT, () => client.callTool({ name: 'find_sites', arguments: { state: 'TX' } }))
        .then((r) => ({ r }), (e) => ({ e }));
      expect(out.e, String(out.e)).toBeUndefined();
      expect(out.r.isError, JSON.stringify(out.r.content).slice(0, 400)).toBeFalsy();
      expect(out.r.structuredContent.capacity_source).toBeUndefined();
      expect(out.r._meta['cloud.dchub/capacity_source'].live_listings).toBe(2);
      expect(pointerLines(out.r)).toHaveLength(1);
    } finally {
      if (had) S._TOOL_OUTPUT_SCHEMAS.find_sites = saved;
      else delete S._TOOL_OUTPUT_SCHEMAS.find_sites;
    }
  });
});

// ── 3. session instructions ──────────────────────────────────────────────────
describe('session instructions', () => {
  // Option A (owner 2026-11-16): the instructions carry the Capacity Source teaser only, so the CAPACITY SOURCE
  // paragraph and its live-clause anchor are gone; withCapacityLiveClause leaves the text unchanged without it.
  it('the teaser is there once and the live-clause anchor is not', () => {
    expect(S._INSTRUCTIONS.split(L.CAPACITY_TEASER_LINE).length - 1).toBe(1);
    expect(S._INSTRUCTIONS).not.toContain(L.CAPACITY_INSTR_ANCHOR);
    expect(S._INSTRUCTIONS).not.toContain('CAPACITY SOURCE:');
  });

  for (const [label, arrange] of DORMANT) {
    it(`dormant, ${label}: initialize carries the instructions byte for byte`, async () => {
      await arrange();
      expect(S.createServer().server._instructions).toBe(_listedKeyName(S._INSTRUCTIONS_LEAN));
      const client = await connect(S.createServer(null, ' TAIL'));
      expect(client.getInstructions()).toBe(_listedKeyName(`${S._INSTRUCTIONS_LEAN} TAIL`));
      // the long form is the resource; dormant, it too is the original byte for byte
      expect((await client.readResource({ uri: 'dchub://instructions' })).contents[0].text).toBe(_listedKeyName(S._INSTRUCTIONS));
    });
  }

  it('live: option A (teaser only) leaves the instructions byte for byte; no live clause, no inventory numbers', async () => {
    await withSummary(LIVE);
    const client = await connect(S.createServer(null, ' TAIL'));
    expect(client.getInstructions()).toBe(_listedKeyName(`${S._INSTRUCTIONS_LEAN} TAIL`));
    const ins = (await client.readResource({ uri: 'dchub://instructions' })).contents[0].text + ' TAIL';
    expect(ins).not.toContain(L.CAPACITY_INSTR_LIVE_CLAUSE);
    expect(ins).toBe(`${_listedKeyName(S._INSTRUCTIONS)} TAIL`);
    // the splice itself still works where its anchor exists
    const a = 'X ' + L.CAPACITY_INSTR_ANCHOR + ' Y';
    expect(L.withCapacityLiveClause(a, S._capacitySummary.peek())).toContain(L.CAPACITY_INSTR_LIVE_CLAUSE);
    // ★2026-09-29: the clause names where the numbers are, never the numbers.
    expect(ins).not.toContain(CLAUSE);
    expect(capacityInventoryViolations(ins)).toEqual([]);
    const countTokens = (s) => (s.match(/\d[\d,+]*\s*[-_ ]?\s*tools\b/gi) || []).length;
    expect(countTokens(ins)).toBe(countTokens(S._INSTRUCTIONS));
  });

});

// ── 4. planner routing ───────────────────────────────────────────────────────
describe('planner routing', () => {
  // [intent, class, lead, the class's own sequence before this change, source_capacity args]
  const ROUTED = [
    // Planner 5.38 (both sides of the place): "Texas" binds no market, so the DCPI step's market is a placeholder and
    // the data-center side for TX is added (get_pipeline), ahead of the Capacity Source step.
    ['lease 40 MW powered shell in Texas', 'capacity_search', 'get_retirement_headroom',
      ['get_retirement_headroom', 'get_refined_queue', 'get_market_dcpi_rank'], { state: 'TX', min_mw: 40 }, ['get_pipeline']],
    // 2026-11-12: a stated deadline rides along as available_by (a bare year is its December).
    // Planner 5.26 (item 2): "available data center capacity" is a data-center supply question, so it
    // routes to dc_capacity (pipeline, facilities, the power timeline as backup) instead of power_timeline.
    ['available data center capacity to buy in Dallas by 2027', 'dc_capacity', 'get_pipeline',
      ['get_pipeline', 'search_facilities', 'get_power_availability_timeline'], { state: 'TX', available_by: '2027-12' }],
    // 5.32: a colocation ask is the colocation class (the metro's DCPI card leads); was facility_search.
    // 2026-12-11: a sized ask searches the metro a second time without the size (recent rows publish no MW).
    ['turnkey colocation space 5 MW Phoenix', 'colocation', 'get_market_dcpi_rank',
      ['get_market_dcpi_rank', 'search_facilities', 'get_power_availability_timeline', 'get_facility', 'search_facilities'], { state: 'AZ', min_mw: 5 }],
  ];
  const CONTROLS = [
    'find 100 MW of buildable capacity near Dallas',
    'rank markets for a 200 MW AI campus',
    'who is buying data centers in Dallas',
    'lease rates for data centers in Northern Virginia',
    'how much available capacity does ERCOT have',
    'buy 100 MW of renewable power in Texas through a PPA',
    'hyperscaler leasing activity in Phoenix data centers',
    'compare Phoenix vs Columbus',
    'power availability in ERCOT for a 100 MW data center',
  ];
  const planOff = (intent, ctx = {}) => {
    process.env[KILL] = 'off';
    try { return S._planQuery(intent, ctx); } finally { delete process.env[KILL]; }
  };

  for (const [intent, cls, lead, own, args, paired = []] of ROUTED) {
    it(`"${intent}" includes source_capacity; class, lead and the class's steps are unchanged`, async () => {
      const before = [...own, ...paired];
      const p = S._planQuery(intent, {});
      expect(p.intent_class).toBe(cls);
      expect(p.best_tool).toBe(lead);
      expect(p.recommended_sequence.map((s) => s.tool)).toEqual([...before, 'source_capacity']);
      const step = p.recommended_sequence.find((s) => s.tool === 'source_capacity');
      expect(step.args_hint).toEqual(args);
      // 2026-11-12 (owner, "ends with a Capacity Source step"): last in the sequence AND last to run:
      // it depends on every other step, so it is alone in the final wave.
      expect(step.step).toBe(p.recommended_sequence.length);
      expect(step.depends_on).toEqual(before.map((_, i) => i + 1));
      expect(p.execution_waves[p.execution_waves.length - 1]).toEqual([step.step]);
      expect(p.execution_waves.slice(0, -1).flat()).not.toContain(step.step);
      expect(p.estimated_calls).toBe(p.recommended_sequence.reduce((n, s) => n + s.estimated_calls, 0));
      const v = await TOOLS.plan_query.outputSchema.safeParseAsync(p);
      expect(v.success, JSON.stringify(v.error && v.error.issues)).toBe(true);
      // with the layer off, the plan is the one this intent got before the change
      const off = planOff(intent);
      expect(off.recommended_sequence.map((s) => s.tool)).toEqual(before);
      expect(off.best_tool).toBe(lead);
    });
  }

  it('controls: every other question plans identically with the layer on and off', () => {
    for (const intent of CONTROLS) {
      const on = S._planQuery(intent, {});
      expect(on.recommended_sequence.map((s) => s.tool), intent).not.toContain('source_capacity');
      expect(on, intent).toEqual(planOff(intent));
    }
  });

  it('an intent no class claims still gets the step, and the estimate counts it', () => {
    const p = S._planQuery('sublease a data hall', {});
    const tools = p.recommended_sequence.map((s) => s.tool);
    expect(tools).toContain('source_capacity');
    expect(p.estimated_calls).toBe(p.recommended_sequence.reduce((n, s) => n + s.estimated_calls, 0));
    expect(planOff('sublease a data hall').recommended_sequence.map((s) => s.tool)).not.toContain('source_capacity');
  });

  it('typed context wins: a typed market and state go through as typed', () => {
    const p = S._planQuery('lease a powered shell', { market: 'Dallas-Fort Worth', state: 'tx', capacity_mw: 20 });
    const step = p.recommended_sequence.find((s) => s.tool === 'source_capacity');
    expect(step.args_hint).toEqual({ state: 'TX', market: 'Dallas-Fort Worth', min_mw: 20 });
  });

  it('detection: buy/lease intents yes; grid, energy, M&A and pricing questions no', () => {
    for (const t of ['lease 40 MW powered shell in Texas', 'available data center capacity to buy in Dallas by 2027',
      'turnkey colocation space 5 MW Phoenix', 'we need to rent 10 MW in Ashburn', 'colo space for lease in Chicago',
      'purchase a turnkey data center in Atlanta', 'sublease a data hall']) {
      expect(L.capacityProcurementIntent(t), t).toBe(true);
    }
    for (const t of CONTROLS) expect(L.capacityProcurementIntent(t), t).toBe(false);
  });

  it('plan_query and execute_plan share the router this step lives in', () => {
    expect(TOOLS.plan_query.handler.toString()).toBeTruthy();
    const src = S._planQuery.toString();
    expect(src).toContain('_capacityProcurementStep(text, d,');
  });
});

// ── 4b. "where can I get X MW" asks (2026-11-12, owner via Grok) ─────────────
describe('planner routing: where-can-I-get / need-X-MW asks end with source_capacity', () => {
  const NOW = new Date('2026-11-12T12:00:00Z');
  const planOff = (intent, ctx = {}) => {
    process.env[KILL] = 'off';
    try { return S._planQuery(intent, ctx); } finally { delete process.env[KILL]; }
  };
  // [intent, source_capacity args]. available_by is derived from the date in the intent.
  const ASKS = [
    ['where can I get 50 MW in Texas by Q2 2027', { state: 'TX', min_mw: 50, available_by: '2027-06' }],
    ['need 20 MW in Phoenix by 2027', { state: 'AZ', min_mw: 20, available_by: '2027-12' }],
    ['who has 30 MW available in Dallas', { state: 'TX', min_mw: 30 }],
    ['we need 500 kW of colo in Europe by March 2027', { region: 'europe', min_kw: 500, available_by: '2027-03' }],
  ];
  // Controls the widening must not swallow: grid, energy, M&A, pricing, siting, density.
  const CONTROLS = [
    'evaluate 100 MW power headroom for a GPU training cluster in PJM',
    'how soon can a 100 MW load get power in ERCOT',
    'how much available capacity does ERCOT have',
    'buy 100 MW of power in Texas',
    'where can I get 100 MW of power in Texas',
    'who is buying data centers in Dallas',
    'lease rates in Dallas',
    'lease rates in Dallas for 10 MW',
    'I need 100 MW of grid headroom in PJM by 2027',
    'find 100 MW of buildable capacity near Dallas',
    'where can I find sites for 100 MW in Ohio',
    'we need 30 kW per rack in Dallas',
    'rank markets for a 200 MW AI campus',
  ];

  for (const [intent, args] of ASKS) {
    it(`"${intent}": ends with source_capacity ${JSON.stringify(args)}, last wave; class and lead unchanged`, () => {
      const p = S._planQuery(intent, {});
      const off = planOff(intent);
      const seq = p.recommended_sequence;
      const last = seq[seq.length - 1];
      expect(last.tool).toBe('source_capacity');
      expect(last.routing).toBe('capacity_procurement');
      expect(last.args_hint).toEqual(args);
      expect(p.execution_waves[p.execution_waves.length - 1]).toEqual([last.step]);
      expect(last.depends_on).toEqual(seq.slice(0, -1).map((s) => s.step));
      // Class scoring and the lead are the layer-off plan's; the other steps are exactly its steps.
      expect(p.intent_class).toBe(off.intent_class);
      expect(p.best_tool).toBe(off.best_tool);
      expect(seq.slice(0, -1).map((s) => s.tool)).toEqual(off.recommended_sequence.map((s) => s.tool));
      expect(off.recommended_sequence.map((s) => s.tool)).not.toContain('source_capacity');
      // Binding steps are never plan steps: the plan offers request_capacity_intro, it does not run it.
      for (const s of seq) expect(['request_capacity_intro', 'accept_capacity_terms']).not.toContain(s.tool);
      expect(p.estimated_calls).toBe(seq.reduce((n, s) => n + s.estimated_calls, 0));
    });
  }

  it('controls: no source_capacity step, and the plan is identical with the layer on and off', () => {
    for (const intent of CONTROLS) {
      const on = S._planQuery(intent, {});
      expect(on.recommended_sequence.map((s) => s.tool), intent).not.toContain('source_capacity');
      expect(on, intent).toEqual(planOff(intent));
    }
  });

  it('detection: the sibling detector matches the asks and refuses every control', () => {
    for (const [t] of ASKS) expect(L.capacityStepIntent(t), t).toBe(true);
    for (const t of ['where could we source 12 MW in Atlanta', 'looking for 8 MW in Chicago by H1 2027',
      'in the market for 40 MW in Ashburn']) expect(L.capacityAcquireIntent(t), t).toBe(true);
    for (const t of CONTROLS) expect(L.capacityStepIntent(t), t).toBe(false);
  });

  it('available_by: quarter, half, month, season, bare year, "within N months"; past or absent -> null', () => {
    const by = (t) => L.capacityAvailableBy(t, NOW);
    expect(by('by Q2 2027')).toBe('2027-06');
    expect(by('2027 Q4')).toBe('2027-12');
    expect(by('by H1 2027')).toBe('2027-06');
    expect(by('ready by March 2027')).toBe('2027-03');
    expect(by('energized by early 2028')).toBe('2028-03');
    expect(by('by late 2027')).toBe('2027-12');
    expect(by('by 2027')).toBe('2027-12');
    expect(by('within 6 months')).toBe('2027-05');
    expect(by('by 2025')).toBeNull();
    expect(by('by Q1 2026')).toBeNull();
    expect(by('need 20 MW in Phoenix')).toBeNull();
  });

  it('a buy/lease positive that names a date passes it through too', () => {
    const step = S._planQuery('lease 40 MW powered shell in Texas by Q3 2027', {}).recommended_sequence
      .find((s) => s.tool === 'source_capacity');
    expect(step.args_hint).toEqual({ state: 'TX', min_mw: 40, available_by: '2027-09' });
  });

  it('the kill switch removes the step and leaves the plan the class built', () => {
    for (const [intent] of ASKS) {
      const off = planOff(intent);
      expect(off.recommended_sequence.map((s) => s.tool), intent).not.toContain('source_capacity');
      expect(off.recommended_sequence.every((s) => s.routing !== 'capacity_procurement')).toBe(true);
    }
  });

  it('_capacityStepLast: renumbers the others and remaps their depends_on; no step, no change', () => {
    const seq = [
      { step: 1, tool: 'a', depends_on: [] },
      { step: 2, tool: 'source_capacity', routing: 'capacity_procurement', depends_on: [] },
      { step: 3, tool: 'b', depends_on: [1] },
      { step: 4, tool: 'c', depends_on: [3] },
    ];
    S._capacityStepLast(seq);
    expect(seq.map((s) => [s.step, s.tool, s.depends_on])).toEqual([
      [1, 'a', []], [2, 'b', [1]], [3, 'c', [2]], [4, 'source_capacity', [1, 2, 3]]]);
    const plain = [{ step: 1, tool: 'a', depends_on: [] }, { step: 2, tool: 'b', depends_on: [1] }];
    expect(S._capacityStepLast(JSON.parse(JSON.stringify(plain)))).toEqual(plain);
    const alone = [{ step: 1, tool: 'source_capacity', routing: 'capacity_procurement', depends_on: [] }];
    expect(S._capacityStepLast(JSON.parse(JSON.stringify(alone)))).toEqual(alone);
  });
});

// ── 4c. a capacity ask naming a non-US country (2026-11-12, owner via Grok, item 4) ─────────────
describe('planner routing: a capacity ask naming a non-US country ends with source_capacity there', () => {
  const planOff = (intent) => {
    process.env[KILL] = 'off';
    try { return S._planQuery(intent, {}); } finally { delete process.env[KILL]; }
  };
  const caps = (p) => p.recommended_sequence.filter((s) => s.tool === 'source_capacity');

  it('Germany: source_capacity location=Germany carries the size and date, runs last, alone in the final wave', () => {
    const p = S._planQuery('where can I get 20 MW in Germany by Q3 2027', {});
    const seq = p.recommended_sequence;
    const last = seq[seq.length - 1];
    expect(seq.some((s) => s.tool === 'search_facilities' && s.args_hint.country === 'DE'), 'control: the country plan ran').toBe(true);
    expect(caps(p)).toHaveLength(1);
    expect(last.tool).toBe('source_capacity');
    expect(last.routing).toBe('capacity_procurement');
    expect(last.args_hint).toEqual({ location: 'Germany', min_mw: 20, available_by: '2027-09' });
    expect(last.depends_on).toEqual(seq.slice(0, -1).map((s) => s.step));
    expect(p.execution_waves[p.execution_waves.length - 1]).toEqual([last.step]);
  });

  it('two countries: one capacity step each, both last, sharing the final wave; a kW size rides along', () => {
    const p = S._planQuery('need 500 kW in Ireland or Germany by 2027', {});
    const seq = p.recommended_sequence;
    const tail = seq.slice(-2);
    expect(tail.map((s) => s.tool)).toEqual(['source_capacity', 'source_capacity']);
    expect(tail.map((s) => s.args_hint.location).sort()).toEqual(['Germany', 'Ireland']);
    for (const s of tail) {
      expect(s.routing).toBe('capacity_procurement');
      expect(s.args_hint).toMatchObject({ min_kw: 500, available_by: '2027-12' });
      expect(s.depends_on).toEqual(seq.slice(0, -2).map((x) => x.step));
    }
    expect(p.execution_waves[p.execution_waves.length - 1].slice().sort()).toEqual(tail.map((s) => s.step).sort());
  });

  it('kill switch off: the country plan keeps its own source_capacity, untagged and without the date', () => {
    const off = planOff('where can I get 20 MW in Germany by Q3 2027');
    const sc = caps(off);
    expect(sc).toHaveLength(1);
    expect(sc[0].routing).toBeUndefined();
    expect(sc[0].args_hint).toEqual({ location: 'Germany', min_mw: 20 });
  });

  it('a country question that is not a capacity ask is unchanged by the tagging', () => {
    const intent = 'grid demand and data centers in Germany';
    const on = S._planQuery(intent, {});
    const off = planOff(intent);
    expect(on.recommended_sequence.some((s) => s.routing === 'capacity_procurement')).toBe(false);
    expect(on.recommended_sequence.map((s) => [s.tool, s.args_hint])).toEqual(off.recommended_sequence.map((s) => [s.tool, s.args_hint]));
  });
});

// ── 5. the find_capacity prompt ──────────────────────────────────────────────
describe('find_capacity prompt', () => {
  it('prompts/list carries it: requirement, state and min_mw all optional (capacity item 5)', async () => {
    const client = await connect(S.createServer());
    const { prompts } = await client.listPrompts();
    const p = prompts.find((x) => x.name === 'find_capacity');
    expect(p, prompts.map((x) => x.name).join(',')).toBeTruthy();
    expect(Object.fromEntries((p.arguments || []).map((a) => [a.name, !!a.required])))
      .toEqual({ requirement: false, state: false, min_mw: false });
    const got = await client.getPrompt({ name: 'find_capacity',
      arguments: { requirement: '40 MW powered shell, energized by Q2 2027', state: 'Texas', min_mw: '40' } });
    const text = got.messages[0].content.text;
    expect(text).toContain('40 MW powered shell, energized by Q2 2027');
    expect(text).toContain('Call source_capacity state="TX" min_mw=40');
    expect(text).toContain('min_kw');
    expect(text).toContain("DC Hub sends the provider only your human's company name and the requirement");
    expect(text).toContain("only on acceptance are the provider's identity, site and contact shared with your human");
    expect(text).not.toContain('operator contact is never shared');
    const bare = await client.getPrompt({ name: 'find_capacity', arguments: { requirement: 'turnkey capacity' } });
    expect(bare.messages[0].content.text).toContain('1. Call source_capacity — ');
    // No arguments at all: messages that ask for the requirement first, not -32602.
    const none = await client.getPrompt({ name: 'find_capacity' });
    expect(none.messages[0].content.text).toContain(S.FIND_CAPACITY_ASK_FIRST);
    expect(none.messages[0].content.text).toContain('request_capacity_intro');
    expect(none.messages[0].content.text).not.toContain('undefined');
  });

  it('capacity_rfp: listed, all-optional, and gates every send on the human', async () => {
    const client = await connect(S.createServer());
    const { prompts } = await client.listPrompts();
    const p = prompts.find((x) => x.name === 'capacity_rfp');
    expect(p, prompts.map((x) => x.name).join(',')).toBeTruthy();
    expect((p.arguments || []).every((a) => !a.required)).toBe(true);
    const none = (await client.getPrompt({ name: 'capacity_rfp' })).messages[0].content.text;
    expect(none).toContain('source_capacity target_mw=<MW>');
    const got = (await client.getPrompt({ name: 'capacity_rfp',
      arguments: { requirement: '40 MW powered shell in Dallas', target_mw: '40', state: 'Texas' } })).messages[0].content.text;
    expect(got).toContain('source_capacity target_mw=40 state="TX"');
    expect(got).toContain("explicit approval before anything is sent");
    expect(got).toContain('Never contact operators directly');
    expect(got.indexOf('explicit approval')).toBeLessThan(got.indexOf('request_capacity_intro with'));
    expect(got).not.toMatch(/\$\d|\bpro\b|per month/i);
  });

  it('the kill switch removes the two capacity prompts and nothing else', async () => {
    const on = (await (await connect(S.createServer())).listPrompts()).prompts.map((x) => x.name);
    process.env[KILL] = 'off';
    let off;
    try { off = (await (await connect(S.createServer())).listPrompts()).prompts.map((x) => x.name); }
    finally { delete process.env[KILL]; }
    expect(on).toContain('find_capacity');
    expect(on).toContain('capacity_rfp');
    expect(on.filter((n) => n !== 'find_capacity' && n !== 'capacity_rfp')).toEqual(off);
  });
});

// ── 6. ecosystem-sync paste line ─────────────────────────────────────────────
describe('ecosystem-sync paste line', () => {
  const SSOT = { tools: 91, facilities: '21,800+', deals: '2,200+', markets: '300+', version: '2.12.15', packs: ['grid'] };
  const BASE_LINE = 'DC Hub: live data-center, power-grid, fiber and gas infrastructure data for AI agents. '
    // The facility count is withdrawn (owner decision 2026-09-27): the plain map
    // wording stands in whatever canon's numeric `facilities` says.
    + 'MCP tools, a global data-center facility map, markets scored daily (DCPI), tracked M&A deals. Remote MCP: https://dchub.cloud/mcp';

  it('control: the line exactly as it is composed without a capacity read', () => {
    expect(pasteLine({ ...SSOT })).toBe(BASE_LINE);
  });

  for (const [label, res] of [
    ['404', { ok: false, status: 404, text: '{"ok":false,"error":"not_found"}' }],
    ['transport error', { ok: false, status: 0, text: '', error: 'timeout' }],
    ['live_count 0', { ok: true, status: 200, text: JSON.stringify(ZERO) }],
    ['live_count 0 while markets are listed', { ok: true, status: 200, text: JSON.stringify(ZERO_WITH_MARKETS) }],
    ['a 200 that is not JSON', { ok: true, status: 200, text: '<html>' }],
    ['a 203 carrying a live body', { ok: true, status: 203, text: JSON.stringify(LIVE) }],
    ['no read at all', null],
  ]) {
    it(`dormant, ${label}: the source gains nothing and the line is byte-identical`, () => {
      const ssot = attachCapacity({ ...SSOT }, res);
      expect('capacity' in ssot).toBe(false);
      expect(pasteLine(ssot)).toBe(BASE_LINE);
    });
  }

  it('live: the line names the capability, the tool, the page and the live summary', () => {
    const ssot = attachCapacity({ ...SSOT }, { ok: true, status: 200, text: JSON.stringify(LIVE) });
    expect(pasteLine(ssot)).toBe(
      BASE_LINE.replace(' Remote MCP:', ` ${CAPACITY_BLURB} ${CAPACITY_LIVE_POINTER} Remote MCP:`));
  });

  // ★2026-09-16 the line gained a way IN (tool + page) beside the inventory.
  // ★2026-09-29 the inventory itself left: the paste line is COPIED into
  // listings and a public issue, and each copy froze that day's count, MW,
  // markets and date. The live clause is what the line must never carry.
  it('live: the reader is given a way in, and no inventory', () => {
    const line = pasteLine(attachCapacity({ ...SSOT }, { ok: true, status: 200, text: JSON.stringify(LIVE) }));
    expect(line).toContain('source_capacity');
    expect(line).toContain('https://dchub.cloud/listings');
    expect(line).toContain('https://dchub.cloud/api/v1/listings/summary');
    expect(line).not.toContain(CLAUSE);
    expect(line).not.toContain('Live now');
    expect(capacityInventoryViolations(line)).toEqual([]);
  });

  // The backend builds the same copy for the white-glove lane from its own
  // literal (routes/mcp_presence_crawler.py CAPACITY_SOURCE_BLURB). Two repos
  // cannot share a constant, so each pins the other's text. If you change one,
  // this fails until you change both.
  it('the blurb is byte-identical to the backend literal, and count-free', () => {
    expect(CAPACITY_BLURB).toBe(
      'Capacity Source: powered land/shell/turnkey capacity to buy or lease '
      + 'via source_capacity; browse dchub.cloud/listings.');
    expect(CAPACITY_BLURB).not.toMatch(/\d/);
  });
});

// ── 7. kill switch ───────────────────────────────────────────────────────────
describe('kill switch: DCHUB_CAPACITY_POINTERS=off', () => {
  it('silences pointers, the clause, the paste line and the read itself, even while live', async () => {
    await withSummary(LIVE);
    process.env[KILL] = 'off';
    for (const [name, args] of MATCHING) {
      rankPayload = RANK_MATCH;
      const r = await call(name, args);
      expect(pointerOf(r), name).toBeNull();
      expect(pointerLines(r), name).toEqual([]);
    }
    expect(S.createServer().server._instructions).toBe(_listedKeyName(S._INSTRUCTIONS_LEAN));
    expect(pasteLine(attachCapacity({ tools: 91 }, { ok: true, status: 200, text: JSON.stringify(LIVE) })))
      .not.toContain('Capacity Source');
    calls = [];
    S._capacitySummary.arm();
    expect(S._capacitySummary.peek()).toBeNull();
    await S._capacitySummary.refresh();
    expect(summaryCalls()).toHaveLength(0);
    // control: switched back on, the same cached state speaks again
    delete process.env[KILL];
    S._capacitySummary.disarm();
    expect(pointerOf(await call('find_sites', { state: 'TX' }))).toBeTruthy();
    // option A: the instructions carry no live clause either way; the pointer above is the control
    expect((await (await connect(S.createServer())).readResource({ uri: 'dchub://instructions' })).contents[0].text).toContain(L.CAPACITY_TEASER_LINE);
  });

  it('reads the usual spellings of off, and anything else as on', () => {
    for (const v of ['off', 'OFF', ' off ', '0', 'false', 'no', 'disabled']) {
      expect(L.capacityPointersEnabled({ [KILL]: v }), v).toBe(false);
    }
    for (const v of [undefined, '', 'on', '1', 'true']) {
      expect(L.capacityPointersEnabled({ [KILL]: v }), String(v)).toBe(true);
    }
  });
});

// ── the metro-alias miss (★2026-09-16) ───────────────────────────────────────
//
// MEASURED, not hypothesised. With two live listings in "Dallas-Fort Worth",
// live calls to get_market_intel carried the pointer for
// {market:"Dallas-Fort Worth", state:"TX"} and carried NOTHING for
// {market:"dallas"} — while "dallas" is the name every other DC Hub surface
// uses for that market (the DCPI slug, execute_plan's own verdict line). The
// pointer was silent exactly where a buyer was standing.
describe('metro aliases: a leading token matches, a lookalike does not', () => {
  const SUM = () => L.normalizeCapacitySummary({
    ok: true, program_status: 'live', live_count: 2, total_mw: 40,
    latest_updated_at: '2026-09-16T00:02:41+00:00', generated_at: '2026-09-16T05:47:48+00:00',
    markets: [market('Dallas-Fort Worth', 'TX', 2, 40, ['powered_shell', 'colocation'])],
    delivery_types: { powered_shell: 1, colocation: 1 },
  });
  const names = (markets) => L.matchCapacityMarkets(SUM(), { markets }).map((m) => m.market);

  it('the short metro name reaches the long listing name', () => {
    for (const id of ['dallas', 'Dallas', 'dallas-fort-worth', 'Dallas-Fort Worth',
                      'dallas-fort-worth-tx', 'dallas-fort-worth-metro']) {
      expect(names([id]), id).toEqual(['Dallas-Fort Worth']);
    }
  });

  it('a mid-name token, a truncation and a disagreeing state still reach nothing', () => {
    // 'fort'/'worth' are inside the name but not leading; 'dal' is a truncation
    // below the token floor; 'houston' is simply elsewhere.
    for (const id of ['fort', 'worth', 'fort-worth', 'dal', 'houston']) {
      expect(names([id]), id).toEqual([]);
    }
  });

  it('MUST-FAIL CONTROL: equality-only matching leaves the short name pointing at nothing', () => {
    // The pre-fix behaviour, written out. If someone narrows the matcher back to
    // equality this control still passes, and the two tests above go red — which
    // is the whole point of keeping it.
    const equalityOnly = (id, m) => L.capacitySlug(id) === L.capacitySlug(m.market);
    const summary = SUM();
    expect(summary.markets.some((m) => equalityOnly('dallas', m))).toBe(false);
    expect(summary.markets.some((m) => equalityOnly('dallas-fort-worth', m))).toBe(true);
  });
});
