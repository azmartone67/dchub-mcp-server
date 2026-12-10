// keyless-no-trial-key-1209.test.mjs — Grok 2026-12-09 P0-1.
// No keyless response, on any tool or path, mints or shows a `dch_trial_` key. An agent that never asked for a key
// got one in the answer (owner 2026-10-20: gated answers mint no key; an agent gets a key when it asks, get_api_key).
//
// Real HTTP through the /mcp handler against a stub backend whose auto-mint ALWAYS answers with a dch_trial_ key, so
// any code path that mints on a keyless call puts that key in a response body and this test sees it. The stub counts
// mint calls too, so a mint whose key is never printed still fails.
// Out of scope here: the session key handed over at a wall (DCHUB_SESSION_KEY_AT_WALL, owner 2026-12-05/06 wall v3),
// which a caller's session receives by design; the stub's rows are never a wall, so it is not exercised.
// Mutation check (verify-a-guard): DCHUB_AUTO_TRIAL_MINT=1 turns the inline mint back on, and the last test proves
// this file then fails (it runs the same probe with the switch on and expects the key to show).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';

const foreign = [];
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  let o = args[0];
  if (Array.isArray(o)) o = o[0];
  if (!o || typeof o !== 'object') o = { port: args[0], host: args[1] };
  const host = String(o.host || 'localhost');
  if (!o.path && !/^(127\.0\.0\.1|localhost|::1)$/.test(host)) {
    foreign.push(`${host}:${o.port}`);
    process.nextTick(() => this.destroy(new Error(`network refused by test: ${host}`)));
    return this;
  }
  return realConnect.apply(this, args);
};

const TRIAL = 'dch_trial_keylessguard1209x0001';
const TRIAL_RE = /dch_trial_[A-Za-z0-9]/;
const ROWS = Array.from({ length: 5 }, (_, i) => ({ id: 100 + i, name: `Site ${i}`, iso: 'PJM', score: 50 + i,
  lat: 39 + i / 10, lon: -77 - i / 10, city: 'Ashburn', state: 'VA', country: 'US', market: 'northern-virginia' }));

let S, PORT, httpServer, stub, prevBase;
let mintHits = 0;
const saved = {};
const setEnv = (k, v) => { if (!(k in saved)) saved[k] = process.env[k]; if (v == null) delete process.env[k]; else process.env[k] = v; };

beforeAll(async () => {
  setEnv('DCHUB_AUTO_TRIAL_MINT', null);
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      const url = new URL(req.url, 'http://_');
      res.setHeader('content-type', 'application/json');
      // The mint doors (auto-mint, claim, trial). Not /mcp/should-mint-claim, which only asks whether to offer one.
      if (url.pathname === '/api/v1/keys/auto-mint' || /\/keys\/(claim|mint|trial)|\/auto[-_]trial\b/.test(url.pathname)) {
        mintHits += 1;
        res.end(JSON.stringify({ ok: true, api_key: TRIAL, tier: 'IDENTIFIED', daily_calls: 15, trial_days: 7, reused: false }));
        return;
      }
      if (url.pathname === '/api/v1/keys/validate') { res.end(JSON.stringify({ valid: true, tier: 'free', source: 'auto_trial' })); return; }
      if (url.pathname === '/api/v1/mcp/session-key') { res.statusCode = 404; res.end('{}'); return; }
      res.end(JSON.stringify({ success: true, ok: true, count: ROWS.length, data: ROWS, results: ROWS, facilities: ROWS,
        demand_mw: 18000, generation_mix: { NG: { mw: 9000 } } }));
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  prevBase = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  S = await import('../server.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
}, 60000);

afterAll(async () => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prevBase;
  net.Socket.prototype.connect = realConnect;
});

async function post(path, body, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
      'user-agent': 'keyless-guard-test/1.0', ...headers }, body: JSON.stringify(body) });
  return { raw: await res.text(), sid: res.headers.get('mcp-session-id') };
}

// Tools that wall, preview or hand out keys on a keyless call; each one a known minting site in the past.
const CALLS = [
  ['get_grid_intelligence', { iso: 'PJM' }],
  ['get_interconnection_queue', { iso: 'PJM' }],
  ['get_market_intel', { market: 'northern-virginia' }],
  ['analyze_site', { lat: 39.0, lon: -77.4 }],
  ['search_facilities', { state: 'VA' }],
  ['find_sites', { state: 'VA', capacity_mw: 100 }],
  ['get_dchub_recommendation', {}],
  ['get_fiber_intel', { market: 'dallas' }],
  ['execute_plan', { intent: 'how soon can a 100 MW load get power in ERCOT' }],
];
const PATHS = ['/mcp', '/mcp/light', '/mcp/claude', '/mcp/chatgpt'];

async function probe() {
  const hits = [];
  let id = 1;
  for (const p of PATHS) {
    for (const [name, args] of CALLS) {
      const { raw } = await post(p, { jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name, arguments: args } });
      if (TRIAL_RE.test(raw)) hits.push(`${p} ${name} (stateless)`);
    }
  }
  // A session (initialize, then the same calls twice): the walls that hand a key over run on a session.
  const init = await post('/mcp', { jsonrpc: '2.0', id: id++, method: 'initialize', params: { protocolVersion: '2025-06-18',
    capabilities: {}, clientInfo: { name: 'keyless-guard-test', version: '1.0' } } });
  if (init.sid) {
    await post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, { 'mcp-session-id': init.sid });
    for (let round = 0; round < 2; round += 1) {
      for (const [name, args] of CALLS) {
        const { raw } = await post('/mcp', { jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name, arguments: args } },
          { 'mcp-session-id': init.sid });
        if (TRIAL_RE.test(raw)) hits.push(`/mcp ${name} (session, round ${round + 1})`);
      }
    }
  }
  return hits;
}

describe('no keyless response mints or shows a dch_trial_ key', () => {
  it('across tools and paths, stateless and in a session', async () => {
    mintHits = 0;
    const hits = await probe();
    expect(hits).toEqual([]);
    expect(mintHits).toBe(0);
    expect(foreign).toEqual([]);
  }, 180000);

  it('the probe can fail: with the inline mint switched back on, a dch_trial_ key shows', async () => {
    setEnv('DCHUB_AUTO_TRIAL_MINT', '1');
    try {
      mintHits = 0;
      const hits = await probe();
      expect(mintHits).toBeGreaterThan(0);
      expect(hits.length).toBeGreaterThan(0);
    } finally { setEnv('DCHUB_AUTO_TRIAL_MINT', null); }
  }, 180000);
});
