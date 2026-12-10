// Owner 2026-12-09: bare /mcp lists the light list for Cursor only (DCHUB_LIGHT_TOOL_LIMITED_ONLY, default on;
// test/light-tool-limited-only-1209.test.mjs). This file pins the rules that switch restores when set to 0.
process.env.DCHUB_LIGHT_TOOL_LIMITED_ONLY = '0';
// registry-path-lean-1202.test.mjs: the official MCP registry URLs (/mcp/registry, /mcp/officialregistry), which VS
// Code's MCP gallery installs, (a) label their session_init tool_list 'full' instead of leaving it empty, and (b) with
// DCHUB_LEAN_ON_REGISTRY_PATHS on, apply the NAMED lean rules of bare /mcp. Unnamed registry monitors keep the full
// catalog, ?catalog=full opts out, and the flag off leaves every path exactly as before.
//   Measured 2026-11-29 22:37Z..2026-12-02 on mcp_sessions: 13 vscode-agent-host sessions on /mcp/registry got
//   234,606 bytes with tool_list NULL, while the same client on /mcp got the 29 KB lean list.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';

const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  let o = args[0];
  if (Array.isArray(o)) o = o[0];
  if (!o || typeof o !== 'object') o = { port: args[0], host: args[1] };
  const host = String(o.host || 'localhost');
  if (!o.path && !/^(127\.0\.0\.1|localhost|::1)$/.test(host)) {
    process.nextTick(() => this.destroy(new Error(`network refused by test: ${host}`)));
    return this;
  }
  return realConnect.apply(this, args);
};

let S, G, SP, PORT, httpServer, stub, prevBase;
const events = [];
const KEYS = ['DCHUB_LEAN_LIST_DEFAULT', 'DCHUB_LEAN_ON_REGISTRY_PATHS', 'DCHUB_GENERIC_LIGHT_LIST', 'DCHUB_API_BASE', 'DCHUB_INTERNAL_KEY'];
const prev = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
beforeAll(async () => {
  process.env.DCHUB_LEAN_LIST_DEFAULT = '1';
  process.env.DCHUB_INTERNAL_KEY = 'test-internal';   // session_init posts only with a key (stub backend)
  delete process.env.DCHUB_GENERIC_LIGHT_LIST;
  delete process.env.DCHUB_LEAN_ON_REGISTRY_PATHS;
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const url = new URL(req.url, 'http://_');
        try { const b = JSON.parse(raw || 'null'); if (b && Object.prototype.hasOwnProperty.call(b, 'tool_list')) events.push(b); } catch (_) {}
        res.setHeader('content-type', 'application/json');
        if (url.pathname === '/api/v1/keys/validate') { res.end(JSON.stringify({ valid: false, tier: 'free' })); return; }
        if (url.pathname === '/api/v1/mcp/session-key') { res.statusCode = 404; res.end('{}'); return; }
        res.end(JSON.stringify({ success: true, count: 0, data: [], results: [] }));
      });
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  prevBase = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  S = await import('../server.mjs');
  G = await import('../lib/light-profile.mjs');
  SP = await import('../lib/slim-profile.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
});
afterAll(async () => {
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  for (const k of KEYS) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
  net.Socket.prototype.connect = realConnect;
});
afterEach(() => { delete process.env.DCHUB_LEAN_ON_REGISTRY_PATHS; process.env.DCHUB_LEAN_LIST_DEFAULT = '1'; });

async function post(path, body, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  const data = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
  let json = null;
  try { json = JSON.parse(data); } catch (_) {}
  return { status: res.status, headers: res.headers, raw, json };
}
const init = (name) => ({ jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name, version: '1.0' } } });
async function listAs(name, ua, path) {
  const h = { 'user-agent': ua };
  const i = await post(path, init(name), h);
  expect(i.status, `${name} ${path}`).toBe(200);
  const sid = i.headers.get('mcp-session-id');
  await post(path, { jsonrpc: '2.0', method: 'notifications/initialized' }, { ...h, 'mcp-session-id': sid });
  const r = await post(path, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, { ...h, 'mcp-session-id': sid });
  expect(r.status, `${name} ${path}`).toBe(200);
  return { names: r.json.result.tools.map((t) => t.name), sid };
}
const waitEvent = async (sid) => {
  for (let i = 0; i < 50; i += 1) {
    const e = events.find((x) => x.session_id === sid || x.sessionId === sid);
    if (e) return e;
    await new Promise((r) => setTimeout(r, 20));
  }
  return null;
};
const REG = ['/mcp/registry', '/mcp/officialregistry'];
const VS = ['vscode-agent-host', 'vscode-agent-host/1.148.0'];

describe('rules (pure)', () => {
  it('registry paths are lean-eligible only with the flag on, and only for the platform rule with the lean default on', () => {
    const ON = { DCHUB_LEAN_LIST_DEFAULT: '1', DCHUB_LEAN_ON_REGISTRY_PATHS: '1' };
    for (const p of REG) {
      expect(G.lightEligiblePath(p, { DCHUB_LEAN_LIST_DEFAULT: '1' }), p).toBe(false);
      expect(G.lightEligiblePath(p, ON), p).toBe(true);
      expect(G.leanDefaultForPlatform({ path: p, platform: 'vscode-agent-host', env: ON }), p).toBe(true);
      expect(G.leanDefaultForPlatform({ path: p, platform: 'vscode-agent-host', env: { DCHUB_LEAN_LIST_DEFAULT: '1' } }), p).toBe(false);
      expect(G.leanDefaultForPlatform({ path: p, platform: 'vscode-agent-host', env: { DCHUB_LEAN_ON_REGISTRY_PATHS: '1' } }), p).toBe(false);
      expect(G.lightForRequest({ path: p, clientName: VS[0], userAgent: VS[1], env: ON }), p).toBe(true);
      expect(G.lightForRequest({ path: p, clientName: 'fixter-monitoring', userAgent: 'node', env: ON }), p).toBe(false);
    }
    // Other source-tag paths are not widened.
    expect(G.lightEligiblePath('/mcp/glama', { DCHUB_LEAN_ON_REGISTRY_PATHS: '1' })).toBe(false);
  });
  it('a source-tag path with no pack is labelled full; anything else keeps its old label', () => {
    expect(SP.toolListLabel(null, '/mcp/registry', true)).toBe('full');
    expect(SP.toolListLabel(null, '/mcp/registry')).toBe(null);
    expect(SP.toolListLabel(null, '/mcp')).toBe('full');
    expect(SP.toolListLabel({ light: true }, '/mcp/registry', true)).toBe('light');
  });
});

describe('real handler', () => {
  it('flag off: VS Code on a registry path still gets the full catalog, and the session is labelled full', async () => {
    for (const p of REG) {
      const r = await listAs(VS[0], VS[1], p);
      expect(r.names.length, p).toBeGreaterThan(50);
      const ev = await waitEvent(r.sid);
      expect(ev && ev.tool_list, p).toBe('full');
    }
  });
  it('flag on: VS Code on a registry path gets the lean list (execute_plan first), labelled light', async () => {
    process.env.DCHUB_LEAN_ON_REGISTRY_PATHS = '1';
    for (const p of REG) {
      const r = await listAs(VS[0], VS[1], p);
      expect(r.names.length, p).toBeLessThan(20);
      expect(r.names[0], p).toBe('execute_plan');
      const ev = await waitEvent(r.sid);
      expect(ev && ev.tool_list, p).toBe('light');
    }
  });
  it('flag on: an unnamed registry monitor keeps the full catalog; ?catalog=full opts VS Code out', async () => {
    process.env.DCHUB_LEAN_ON_REGISTRY_PATHS = '1';
    expect((await listAs('fixter-monitoring', 'node', '/mcp/registry')).names.length).toBeGreaterThan(50);
    expect((await listAs(VS[0], VS[1], '/mcp/registry?catalog=full')).names.length).toBeGreaterThan(50);
  });
});
