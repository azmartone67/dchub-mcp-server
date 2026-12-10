// Grok 2026-12-09 16:40 MST (A9): one keyless /mcp session at ~22:20Z listed 12 tools (the /mcp/light set) while three
// fresh /mcp sessions listed 99. Every path by which plain /mcp could serve the light list to a client the light rules
// do not name, each driven through the real handler (stub backend, no network):
//   1. a session id minted on /mcp/light, then used on /mcp (the URL's profile must win, not the session's);
//   2. /mcp/light's list built first, then a sessionless /mcp list (the list cache is keyed by platform, not path);
//   3. a session initialized on /mcp, listed on /mcp/light and then on /mcp again.
// Named light clients (claude-code, Cursor, VS Code, Copilot, opencode, Codex) get the light list on /mcp by design
// (DCHUB_LIGHT_FOR_CLI, DCHUB_LEAN_LIST_DEFAULT); that is not under test here.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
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

const PRO = 'dch_live_mcplightsid1209x';
// 400 facility rows with a long note each: a keyed search_facilities answer
// far over 12,000 characters, which /mcp serves whole.
const ROWS = Array.from({ length: 400 }, (_, i) => ({
  id: 1000 + i, name: `Facility ${i}`, provider: 'Operator', city: 'Ashburn', state: 'VA', country: 'US',
  lat: 39 + i / 1000, lon: -77 - i / 1000, capacity_mw: 10 + i,
  note: 'x'.repeat(120),
}));

let S, G, PORT, httpServer, stub, prevBase;
// Decision E (2026-11-28, DCHUB_LEAN_LIST_DEFAULT, default ON) is pinned in test/lean-list-default-1128.test.mjs. This
// file pins every other light rule, so it runs with that switch thrown: opencode, GitHub Copilot (VS Code) and unnamed
// clients then get exactly what they got before it.
const PREV = Object.fromEntries(['DCHUB_LEAN_LIST_DEFAULT', 'DCHUB_W2K_LEAN_KEY_TOOLS', 'DCHUB_LEAN_UNNAMED', 'DCHUB_GENERIC_LIGHT_LIST']
  .map((k) => [k, process.env[k]]));
process.env.DCHUB_LEAN_LIST_DEFAULT = '1';   // production 2026-12-09
process.env.DCHUB_W2K_LEAN_KEY_TOOLS = '1';  // production: the light list is 12 with the two key tools
delete process.env.DCHUB_LEAN_UNNAMED;
delete process.env.DCHUB_GENERIC_LIGHT_LIST;

beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      let b = '';
      req.on('data', (c) => { b += c; });
      req.on('end', () => {
        const url = new URL(req.url, 'http://_');
        res.setHeader('content-type', 'application/json');
        if (url.pathname === '/api/v1/keys/validate') {
          let key = '';
          try { key = JSON.parse(b || '{}').api_key || ''; } catch (_) {}
          res.end(JSON.stringify(key === PRO
            ? { valid: true, tier: 'pro', developer_id: 'dev_light', email: 'g@example.com' }
            : { valid: false, tier: 'free' }));
          return;
        }
        if (url.pathname === '/api/v1/mcp/session-key') { res.statusCode = 404; res.end('{}'); return; }
        res.end(JSON.stringify({ success: true, count: ROWS.length, total: ROWS.length, data: ROWS, results: ROWS }));
      });
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  prevBase = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  S = await import('../server.mjs');
  G = await import('../lib/light-profile.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
});

afterAll(async () => {
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE;
  else process.env.DCHUB_API_BASE = prevBase;
  net.Socket.prototype.connect = realConnect;
  for (const [k, v] of Object.entries(PREV)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

async function post(path, body, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  const data = raw.includes('data: ')
    ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('')
    : raw;
  let json = null;
  try { json = JSON.parse(data); } catch (_) {}
  return { status: res.status, headers: res.headers, raw, json };
}

const LIST = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} };
const INIT = (name) => ({ jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1.0' } } });
const UA = { 'user-agent': 'python-httpx/0.28.1' };   // an unnamed agent harness, as Grok's runs send
const names = (r) => ((r.json && r.json.result && r.json.result.tools) || []).map((t) => t.name);
async function init(path, name) {
  const r = await post(path, INIT(name), UA);
  const sid = r.headers.get('mcp-session-id');
  if (sid) await post(path, { jsonrpc: '2.0', method: 'notifications/initialized' }, { ...UA, 'mcp-session-id': sid });
  return sid;
}

describe('A9: plain /mcp never lists the light set to an unnamed client', () => {
  it('control: /mcp/light lists the light set (12 with the key tools)', async () => {
    const n = names(await post('/mcp/light', LIST, UA));
    expect(n[0]).toBe('execute_plan');
    expect(n.length).toBeLessThanOrEqual(12);
  });
  it('1. a /mcp/light session id reused on /mcp lists the full catalog', async () => {
    const sid = await init('/mcp/light', 'grok-acceptance');
    expect(sid).toBeTruthy();
    expect(names(await post('/mcp/light', LIST, { ...UA, 'mcp-session-id': sid })).length).toBeLessThanOrEqual(12);
    expect(names(await post('/mcp', LIST, { ...UA, 'mcp-session-id': sid })).length).toBeGreaterThan(80);
  });
  it('2. /mcp/light listed first, then a sessionless /mcp list: full catalog', async () => {
    await post('/mcp/light', LIST, UA);
    expect(names(await post('/mcp', LIST, UA)).length).toBeGreaterThan(80);
  });
  it('3. a /mcp session listed on /mcp/light, then on /mcp again: full catalog', async () => {
    const sid = await init('/mcp', 'grok-acceptance');
    expect(sid).toBeTruthy();
    expect(names(await post('/mcp', LIST, { ...UA, 'mcp-session-id': sid })).length).toBeGreaterThan(80);
    expect(names(await post('/mcp/light', LIST, { ...UA, 'mcp-session-id': sid })).length).toBeLessThanOrEqual(12);
    expect(names(await post('/mcp', LIST, { ...UA, 'mcp-session-id': sid })).length).toBeGreaterThan(80);
  });
  it('no outbound network', () => { expect(foreign).toEqual([]); });
});
