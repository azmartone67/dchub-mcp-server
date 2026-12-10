// Owner 2026-12-09: bare /mcp lists the light list for Cursor only (DCHUB_LIGHT_TOOL_LIMITED_ONLY, default on;
// test/light-tool-limited-only-1209.test.mjs). This file pins the rules that switch restores when set to 0.
process.env.DCHUB_LIGHT_TOOL_LIMITED_ONLY = '0';
// lean-list-default-1128.test.mjs: owner Decision E (2026-11-28 8:53 PM America/Phoenix), the short tool list by default.
// DCHUB_LEAN_LIST_DEFAULT, default off; on when set to 1/true/yes/on. These tests run with it on.
//
// Rules asserted through the real handler (local stub backend, network refused):
//   * opencode (clientInfo or UA), GitHub Copilot in VS Code (clientInfo "github-copilot", "vscode agent host") and an
//     unnamed client get the ten-tool light list on bare /mcp, execute_plan first, under 30 KB;
//   * Cursor, Grok, directory crawlers and web bots keep the full catalog, and so does anyone sending ?catalog=full or
//     X-DCHUB-Catalog: full;
//   * the Copilot CLI ("copilot-cli", "github-copilot-developer") is light already and stays light;
//   * DCHUB_LEAN_LIST_DEFAULT=0 serves every one of those clients the full catalog again;
//   * while the item-8 test (DCHUB_GENERIC_LIGHT_LIST) is on, its arms decide for unnamed clients, so its holdout keeps
//     the full catalog;
//   * an unlisted tool is still callable by name (the list is a listing scope);
//   * MCP-Protocol-Version variants: a list, quotes or whitespace around real dates is served, "garbage" keeps the 400,
//     and a protocol_version 400 is counted by {raw header, clientInfo name, User-Agent}.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';
import { protocolHeaderVerdict, protocolHeaderVariant } from '../lib/mcp-request-shape.mjs';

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

let S, G, PORT, httpServer, stub, prevBase;
const prev = { lean: process.env.DCHUB_LEAN_LIST_DEFAULT, gll: process.env.DCHUB_GENERIC_LIGHT_LIST };
beforeAll(async () => {
  process.env.DCHUB_LEAN_LIST_DEFAULT = '1';
  delete process.env.DCHUB_GENERIC_LIGHT_LIST;
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      req.on('data', () => {});
      req.on('end', () => {
        const url = new URL(req.url, 'http://_');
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
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
});
afterAll(async () => {
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prevBase;
  for (const [k, v] of [['DCHUB_LEAN_LIST_DEFAULT', prev.lean], ['DCHUB_GENERIC_LIGHT_LIST', prev.gll]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  net.Socket.prototype.connect = realConnect;
});
afterEach(() => { process.env.DCHUB_LEAN_LIST_DEFAULT = '1'; delete process.env.DCHUB_GENERIC_LIGHT_LIST; });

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
const ON = { DCHUB_LEAN_LIST_DEFAULT: '1' };
const LIST = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
const init = (name, protocolVersion = '2025-06-18') => ({ jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion, capabilities: {}, clientInfo: { name, version: '1.0' } } });
// Initialize as `name`, then list in that session: the path real clients take.
async function listAs(name, headers = {}, path = '/mcp') {
  const i = await post(path, init(name), headers);
  expect(i.status, name).toBe(200);
  const sid = i.headers.get('mcp-session-id');
  await post(path, { jsonrpc: '2.0', method: 'notifications/initialized' }, { ...headers, 'mcp-session-id': sid });
  const r = await post(path, LIST, { ...headers, 'mcp-session-id': sid });
  expect(r.status, name).toBe(200);
  return { names: r.json.result.tools.map((t) => t.name), bytes: Buffer.byteLength(r.raw), sid };
}

// PINNED, not read back from LIGHT_TOOLS.
const TEN = [
  'execute_plan', 'discover_tools',
  'get_market_dcpi_rank', 'get_grid_intelligence', 'get_interconnection_queue', 'search_facilities',
  'find_sites', 'analyze_site', 'source_capacity', 'get_changes',
];
const LEAN_CLIENTS = [
  ['opencode', {}],
  ['github-copilot', { 'user-agent': 'node' }],
  ['vscode agent host', {}],
];
// Owner 2026-11-30 lean-off (shipped 2026-12-01): an unnamed client gets the full catalog unless DCHUB_LEAN_UNNAMED=1.
const UNNAMED = ['mcp-client', { 'user-agent': 'node' }];
// Cursor left this list 2026-11-30 (owner option B): it is a light host again, see cursor-lean-option-b-1130.test.mjs.
const FULL_CLIENTS = [
  ['grok', { 'user-agent': 'grok-mcp/1.0' }],
];
const DIRECTORY_UAS = [
  'Smithery/1.0 (+https://smithery.ai)',
  'Mozilla/5.0 (compatible; Glama/1.0; +https://glama.ai/mcp)',
  'MuseDirectory/1.0 (+https://musedirectory.ai)',
  'PulseMCP/1.0 (+https://www.pulsemcp.com)',
  'mcp.so-bot/1.0 (+https://mcp.so)',
  'GitHub-MCP-Registry/1.0 (+https://github.com/mcp)',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
];

describe('Decision E: the light list by default', () => {
  it('the flag is off unless set to 1/true/yes/on', () => {
    expect(G.leanListDefaultOn({})).toBe(false);
    for (const v of ['0', 'false', 'no', 'off', 'OFF']) expect(G.leanListDefaultOn({ DCHUB_LEAN_LIST_DEFAULT: v }), v).toBe(false);
    expect(G.leanListDefaultOn({ DCHUB_LEAN_LIST_DEFAULT: '1' })).toBe(true);
  });

  it('an unnamed client gets the full catalog by default; DCHUB_LEAN_UNNAMED=1 brings back its light list', async () => {
    const full = await listAs(...UNNAMED);
    expect(full.names.length, 'full catalog').toBeGreaterThan(40);
    expect(full.names).toContain('search');
    process.env.DCHUB_LEAN_UNNAMED = '1';
    try {
      const lean = await listAs(...UNNAMED);
      expect(lean.names).toEqual(TEN);
      expect(lean.bytes).toBeLessThanOrEqual(30000);
    } finally { delete process.env.DCHUB_LEAN_UNNAMED; }
  });

  it('opencode and GitHub Copilot (VS Code) get the ten tools, execute_plan first, under 30 KB', async () => {
    for (const [name, h] of LEAN_CLIENTS) {
      const { names, bytes } = await listAs(name, h);
      expect(names, name).toEqual(TEN);
      expect(bytes, name).toBeLessThanOrEqual(30000);
    }
    // opencode by User-Agent alone, on a stateless list.
    const r = await post('/mcp', LIST, { 'user-agent': 'opencode/1.19.6' });
    expect(r.json.result.tools.map((t) => t.name)).toEqual(TEN);
  });

  it('CONTROL: Grok and every directory crawler keep the full catalog (the size check can fail)', async () => {
    for (const [name, h] of FULL_CLIENTS) {
      const { names, bytes } = await listAs(name, h);
      expect(names.length, name).toBeGreaterThan(80);
      expect(bytes, name).toBeGreaterThan(30000);
    }
    for (const ua of DIRECTORY_UAS) {
      const r = await post('/mcp', LIST, { 'user-agent': ua });
      expect(r.status, ua).toBe(200);
      expect(r.json.result.tools.length, ua).toBeGreaterThan(80);
    }
  });

  it('the Copilot CLI stays on the light list', async () => {
    for (const name of ['copilot-cli', 'github-copilot-developer']) {
      const { names } = await listAs(name, { 'user-agent': 'copilot-cli/1.0.117' });
      expect(names.length, name).toBe(10);
      expect(names[0], name).toBe('execute_plan');
    }
  });

  it('?catalog=full and X-DCHUB-Catalog: full still serve the full catalog to a lean client', async () => {
    const a = await listAs('opencode', {}, '/mcp?catalog=full');
    expect(a.names.length).toBeGreaterThan(80);
    const b = await listAs('github-copilot', { 'x-dchub-catalog': 'full' });
    expect(b.names.length).toBeGreaterThan(80);
  });

  it('DCHUB_LEAN_LIST_DEFAULT=0 serves every lean client the full catalog again', async () => {
    process.env.DCHUB_LEAN_LIST_DEFAULT = '0';
    for (const [name, h] of LEAN_CLIENTS) {
      const { names } = await listAs(name, h);
      expect(names.length, name).toBeGreaterThan(80);
    }
  });

  it('while the item-8 test is on, its arms decide for unnamed clients (no unnamed caller is forced lean)', () => {
    expect(G.leanDefaultForUnnamed({ path: '/mcp', unnamed: true, userAgent: 'node', env: ON }), 'lean-off 2026-12-01').toBe(false);
    const UN = { ...ON, DCHUB_LEAN_UNNAMED: '1' };
    expect(G.leanDefaultForUnnamed({ path: '/mcp', unnamed: true, userAgent: 'node', env: UN })).toBe(true);
    expect(G.leanDefaultForUnnamed({ path: '/mcp', unnamed: true, userAgent: 'node', env: { DCHUB_LEAN_UNNAMED: '1' } }), 'default off').toBe(false);
    expect(G.leanDefaultForUnnamed({ path: '/mcp', unnamed: true, userAgent: 'node', genericTestOn: true, env: ON })).toBe(false);
    expect(G.leanDefaultForUnnamed({ path: '/mcp/claude', unnamed: true, userAgent: 'node', env: ON })).toBe(false);
    expect(G.leanDefaultForUnnamed({ path: '/mcp', unnamed: false, userAgent: 'node', env: ON })).toBe(false);
    expect(G.leanDefaultForUnnamed({ path: '/mcp', unnamed: true, userAgent: 'node', fullCatalog: true, env: ON })).toBe(false);
    expect(G.leanDefaultForUnnamed({ path: '/mcp', unnamed: true, userAgent: 'node', env: { ...ON, DCHUB_MCP_LIGHT_LIST_DISABLE: '1' } })).toBe(false);
  });

  it('an unlisted tool is still callable by name from a lean session', async () => {
    const { sid } = await listAs('opencode');
    const r = await post('/mcp', { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'get_gas_index', arguments: {} } },
      { 'mcp-session-id': sid });
    expect(r.status).toBe(200);
    expect(r.json.error?.code).not.toBe(-32601);
  });

  it('frozen and explicit paths are untouched: /mcp/claude and /mcp/chatgpt list what they listed', async () => {
    const c = await post('/mcp/claude', LIST, { 'user-agent': 'opencode/1.19.6' });
    const g = await post('/mcp/chatgpt', LIST, { 'user-agent': 'opencode/1.19.6' });
    process.env.DCHUB_LEAN_LIST_DEFAULT = '0';
    const c0 = await post('/mcp/claude', LIST, { 'user-agent': 'opencode/1.19.6' });
    const g0 = await post('/mcp/chatgpt', LIST, { 'user-agent': 'opencode/1.19.6' });
    expect(c.json.result.tools.map((t) => t.name)).toEqual(c0.json.result.tools.map((t) => t.name));
    expect(g.json.result.tools.map((t) => t.name)).toEqual(g0.json.result.tools.map((t) => t.name));
  });
});

describe('MCP-Protocol-Version variants (Brain paste 2, item 2)', () => {
  it('a list, quotes or whitespace around real dates is a variant; a bare supported date is ok; garbage is not', () => {
    expect(protocolHeaderVerdict('2025-06-18')).toBe('ok');
    expect(protocolHeaderVerdict('2099-01-01')).toBe('newer');
    expect(protocolHeaderVerdict('"2025-06-18"')).toBe('variant');
    expect(protocolHeaderVerdict(' 2025-06-18 ,2025-03-26')).toBe('variant');
    expect(protocolHeaderVerdict('2025-06-18, 2025-03-26')).toBe('variant');
    expect(protocolHeaderVerdict('["2025-03-26"]')).toBe('variant');
    expect(protocolHeaderVariant('2025-06-18 2026-07-28')).toBe('2025-06-18,2026-07-28');
    for (const v of ['garbage', '2025-06-18, garbage', '1999-01-01', '"1999-01-01"', 'v1']) {
      expect(protocolHeaderVerdict(v), v).toBe('unsupported');
    }
  });

  it('in a session, a variant header is served; garbage keeps the SDK 400 and is counted with name and UA', async () => {
    const h = { 'user-agent': 'proto-variant-test/1.0' };
    const i = await post('/mcp', init('proto-variant-client'), h);
    const sid = i.headers.get('mcp-session-id');
    const ok = await post('/mcp', LIST, { ...h, 'mcp-session-id': sid, 'mcp-protocol-version': '"2025-06-18", 2025-03-26' });
    expect(ok.status).toBe(200);
    S._proto400ForTest.clear();
    const bad = await post('/mcp', LIST, { ...h, 'mcp-session-id': sid, 'mcp-protocol-version': 'garbage' });
    expect(bad.status).toBe(400);
    await new Promise((r) => setTimeout(r, 20));
    const top = S._proto400Top();
    expect(top).toEqual([{ header: 'garbage', client_name: 'proto-variant-client', user_agent: 'proto-variant-test/1.0', count: 1 }]);
  });

  it('QA and install-test traffic is logged but not counted', async () => {
    S._proto400ForTest.clear();
    // A full-list client: a light list is answered from the cached projection before the SDK reads the header.
    const h = { 'user-agent': 'proto-qa/1.0 grok-bot-install-test' };
    const i = await post('/mcp', init('proto-qa-client'), h);
    expect(i.status).toBe(200);
    const sid = i.headers.get('mcp-session-id');
    const bad = await post('/mcp', LIST, { ...h, 'mcp-session-id': sid, 'mcp-protocol-version': 'garbage' });
    expect(bad.status, bad.raw.slice(0, 200)).toBe(400);
    await new Promise((r) => setTimeout(r, 20));
    expect(S._proto400Top()).toEqual([]);
  });
});
