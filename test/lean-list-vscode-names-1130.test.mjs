// Owner 2026-12-09: bare /mcp lists the light list for Cursor only (DCHUB_LIGHT_TOOL_LIMITED_ONLY, default on;
// test/light-tool-limited-only-1209.test.mjs). This file pins the rules that switch restores when set to 0.
process.env.DCHUB_LIGHT_TOOL_LIMITED_ONLY = '0';
// lean-list-vscode-names-1130.test.mjs: every clientInfo name and User-Agent that VS Code builds and GitHub Copilot in
// VS Code send gets the lean list on bare /mcp (Decision E, DCHUB_LEAN_LIST_DEFAULT on), through the real handler and
// through the sid tag a second replica reads, and on a stateless call that names Copilot only in its UA or X-MCP-Client
// (platform copilot / vscode-agent-host). Grok, Cursor and an unknown client keep the full catalog. The init log line
// carries the raw name, version and UA product. Also: the lean list (key tools on, as in production) stays at or under 32 KB with
// execute_plan first, and a session served the full catalog logs one [list-full] line with its name, version and UA.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';
import { mintSessionId, clientNameFromSid } from '../lib/session-client-tag.mjs';
import { fullListLogLine, FULL_LIST_LOG_MIN_BYTES, initClientLogFields } from '../lib/session-list-event.mjs';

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
const prev = { lean: process.env.DCHUB_LEAN_LIST_DEFAULT, gll: process.env.DCHUB_GENERIC_LIGHT_LIST,
  w2k: process.env.DCHUB_WALL_TO_KEY_V1, lk: process.env.DCHUB_W2K_LEAN_KEY_TOOLS };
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
  for (const [k, v] of [['DCHUB_LEAN_LIST_DEFAULT', prev.lean], ['DCHUB_GENERIC_LIGHT_LIST', prev.gll],
    ['DCHUB_WALL_TO_KEY_V1', prev.w2k], ['DCHUB_W2K_LEAN_KEY_TOOLS', prev.lk]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
  net.Socket.prototype.connect = realConnect;
});
afterEach(() => {
  process.env.DCHUB_LEAN_LIST_DEFAULT = '1';
  for (const k of ['DCHUB_GENERIC_LIGHT_LIST', 'DCHUB_WALL_TO_KEY_V1', 'DCHUB_W2K_LEAN_KEY_TOOLS']) delete process.env[k];
});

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
const init = (name, protocolVersion = '2025-06-18', version = '1.0') => ({ jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion, capabilities: {}, clientInfo: { name, version } } });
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


const TEN_FIRST = 'execute_plan';
// Names already matched before 2026-11-30 (kept here so a later edit cannot drop them) and the names added that day.
const VSCODE_NAMES_BEFORE = [
  'Visual Studio Code', 'Visual Studio Code - Insiders', 'visual studio code', 'VISUAL STUDIO CODE - INSIDERS',
  'Visual Studio Code/1.106.0', 'Visual Studio Code 1.106.0', 'VisualStudioCode', 'Visual Studio Code - Exploration',
  'github-copilot', 'GitHub Copilot', 'github_copilot', 'GitHubCopilot', 'github-copilot-chat', 'vscode agent host',
];
const VSCODE_NAMES_ADDED = [
  'vscode', 'VSCode', 'vs-code', 'VS Code', 'vscode-copilot', 'vscode/1.106.0', 'Code - OSS', 'code-oss', 'VSCodium',
  'copilot', 'Copilot', 'copilot-chat', 'GitHub.copilot-chat', 'GitHubCopilotChat', 'Copilot/1.2.3',
  // VS Code's agent host as dchub-backend measured it on mcp_sessions 2026-11-18 (routes/mcp_client_class.py).
  'vscode-agent-host', 'vscode-agent-host-insider',
  // Every other name the platform classifier tags 'copilot' (coordinator 2026-11-30: platform copilot gets lean).
  'Copilot Studio', 'copilot-intellij', 'JetBrains-IC-copilot-intellij', 'Xcode-copilot-xcode', 'microsoft-copilot',
];
const VSCODE_NAMES = [...VSCODE_NAMES_BEFORE, ...VSCODE_NAMES_ADDED];
const VSCODE_UAS = [
  'Visual Studio Code/1.106.0', 'Visual Studio Code - Insiders/1.107.0-insider', 'Visual Studio Code - Exploration/1.107.0',
  'vscode/1.106.0', 'Code - OSS/1.106.0', 'VSCodium/1.106.0', 'GitHubCopilotChat/0.30.0',
  'vscode-agent-host/1.147.0', 'vscode-agent-host-insider/1.148.0',
];
// Full by design or by absence of a rule. Each name is named by the classifier (never unnamed), so a full list here
// means no light rule matched.
const FULL_NAMES = [
  ['grok', { 'user-agent': 'grok-mcp/1.0' }], ['acme-agent', { 'user-agent': 'acme/1.0' }],
  // Cursor names are light hosts again since 2026-11-30 (option B): cursor-lean-option-b-1130.test.mjs.
  ['zed-assistant', { 'user-agent': 'GitHubCopilot/1.2' }],
];

describe('GitHub Copilot in VS Code: every name it sends gets the lean list', () => {
  it('rule level: each name and each UA is a lean identity; no full-list name is', () => {
    for (const name of VSCODE_NAMES) {
      expect(G.lightForRequest({ path: '/mcp', clientName: name, userAgent: 'node', env: ON }), name).toBe(true);
    }
    for (const ua of VSCODE_UAS) {
      expect(G.lightForRequest({ path: '/mcp', clientName: '', userAgent: ua, env: ON }), ua).toBe(true);
    }
    for (const [name, h] of FULL_NAMES) {
      expect(G.lightForRequest({ path: '/mcp', clientName: name, userAgent: h['user-agent'] || 'node', env: ON }), name).toBe(false);
    }
    // The platform rule: copilot and vscode-agent-host, bare /mcp, flag on, no full-catalog ask.
    for (const pl of ['copilot', 'vscode-agent-host']) {
      expect(G.leanDefaultForPlatform({ path: '/mcp', platform: pl, env: ON }), pl).toBe(true);
      expect(G.leanDefaultForPlatform({ path: '/mcp', platform: pl, env: {} }), `${pl} flag off`).toBe(false);
      expect(G.leanDefaultForPlatform({ path: '/mcp', platform: pl, fullCatalog: true, env: ON }), `${pl} full`).toBe(false);
      expect(G.leanDefaultForPlatform({ path: '/mcp/claude', platform: pl, env: ON }), `${pl} path`).toBe(false);
    }
    for (const pl of ['grok', 'cursor', 'acme-agent', 'mcp']) {
      expect(G.leanDefaultForPlatform({ path: '/mcp', platform: pl, env: ON }), pl).toBe(false);
    }
  });

  it('the added names are lean only while DCHUB_LEAN_LIST_DEFAULT is on, and the rollback switch still works', () => {
    for (const name of VSCODE_NAMES_ADDED) {
      expect(G.lightForRequest({ path: '/mcp', clientName: name, userAgent: 'node', env: {} }), name).toBe(false);
      expect(G.lightForRequest({ path: '/mcp', clientName: name, userAgent: 'node',
        env: { ...ON, DCHUB_MCP_LIGHT_LIST_DISABLE: '1' } }), name).toBe(false);
    }
  });

  it('through the real handler: initialize as each name, list, get the lean list with execute_plan first', async () => {
    for (const name of VSCODE_NAMES) {
      const { names, bytes } = await listAs(name, { 'user-agent': 'node' });
      expect(names[0], name).toBe(TEN_FIRST);
      expect(names.length, name).toBeLessThanOrEqual(12);
      expect(bytes, name).toBeLessThanOrEqual(32768);
    }
    for (const ua of VSCODE_UAS) {
      const r = await post('/mcp', LIST, { 'user-agent': ua });
      expect(r.json.result.tools[0].name, ua).toBe(TEN_FIRST);
      expect(r.json.result.tools.length, ua).toBeLessThanOrEqual(12);
    }
    // Stateless, no clientInfo: Copilot named only by the UA product or by X-MCP-Client (platform copilot).
    for (const h of [{ 'user-agent': 'GitHubCopilot/1.2' }, { 'user-agent': 'node', 'x-mcp-client': 'copilot' },
      { 'user-agent': 'node', 'x-mcp-client': 'vscode-agent-host' }]) {
      const r = await post('/mcp', LIST, h);
      expect(r.json.result.tools[0].name, JSON.stringify(h)).toBe(TEN_FIRST);
      expect(r.json.result.tools.length, JSON.stringify(h)).toBeLessThanOrEqual(12);
    }
    // A session id this replica never saw (the name is lost): the UA still names the platform.
    const lost = await post('/mcp', LIST, { 'user-agent': 'GitHubCopilot/1.2', 'mcp-session-id': '00000000-0000-4000-8000-000000000000' });
    expect(lost.status).toBe(200);
    expect(lost.json.result.tools[0].name).toBe(TEN_FIRST);
  });

  it('NEGATIVE: Grok and an unknown client keep the full catalog (a Copilot UA does not override a named client)', async () => {
    for (const [name, h] of FULL_NAMES) {
      const { names, bytes } = await listAs(name, h);
      expect(names.length, name).toBeGreaterThan(80);
      expect(bytes, name).toBeGreaterThan(32768);
    }
  });

  it('a second replica: the sid carries a token that is lean by the same rule as the name', () => {
    const env = { DCHUB_INTERNAL_KEY: 'test-secret' };
    for (const name of VSCODE_NAMES) {
      const token = clientNameFromSid(mintSessionId(name, { env }), { env });
      expect(token, name).toBeTruthy();
      expect(G.lightForRequest({ path: '/mcp', clientName: token, userAgent: 'node', env: ON }), `${name} -> ${token}`).toBe(true);
    }
    for (const [name] of FULL_NAMES.filter(([n]) => !/^cursor/.test(n))) {
      const token = clientNameFromSid(mintSessionId(name, { env }), { env });
      expect(token === null || !G.lightForRequest({ path: '/mcp', clientName: token, userAgent: 'node', env: ON }), name).toBe(true);
    }
  });
});

describe('the lean list size, as production serves it (key tools on)', () => {
  it('VS Code with DCHUB_W2K_LEAN_KEY_TOOLS on: execute_plan first, at or under 32 KB', async () => {
    process.env.DCHUB_WALL_TO_KEY_V1 = '1';
    process.env.DCHUB_W2K_LEAN_KEY_TOOLS = '1';
    for (const name of ['Visual Studio Code', 'vscode', 'opencode']) {
      const { names, bytes } = await listAs(name, { 'user-agent': 'node' });
      expect(names[0], name).toBe(TEN_FIRST);
      expect(names, name).toContain('recover_my_key');
      expect(bytes, name).toBeLessThanOrEqual(32768);
    }
  });
});

describe('[list-full] log line', () => {
  it('init line fields: raw name, version and the UA product only, scrubbed', () => {
    expect(initClientLogFields({ clientName: 'vscode-agent-host', clientVersion: '1.147.0',
      userAgent: 'vscode-agent-host/1.147.0 (Darwin; arm64) node/22 a.person@example.com' }))
      .toBe(' name="vscode-agent-host" version="1.147.0" ua_product="vscode-agent-host/1.147.0"');
    expect(initClientLogFields({ userAgent: 'x.y@example.com/1.0' })).toBe(' name="" version="" ua_product="<email>/1.0"');
  });

  it('handler: the [MCP] init line carries the raw clientInfo name, version and UA product', async () => {
    const lines = [];
    const orig = console.log;
    console.log = (...a) => { lines.push(a.join(' ')); };
    try { await post('/mcp', init('vscode-agent-host', '2025-06-18', '1.147.0'), { 'user-agent': 'vscode-agent-host/1.147.0 (x)' }); }
    finally { console.log = orig; }
    const ln = lines.find((l) => l.startsWith('[MCP] init sid='));
    expect(ln, lines.join('\n')).toMatch(/ name="vscode-agent-host" version="1\.147\.0" ua_product="vscode-agent-host\/1\.147\.0"$/);
  });

  it('pure: only at full-list size, no email, no quotes, fields cut short', () => {
    expect(fullListLogLine({ listBytes: FULL_LIST_LOG_MIN_BYTES - 1, clientName: 'x' })).toBeNull();
    const line = fullListLogLine({ listBytes: 233680, clientName: 'Visual "Studio" Code', clientVersion: '1.106.0',
      userAgent: 'agent/1.0 (contact a.person@example.com)', path: '/mcp' });
    expect(line).toBe('[list-full] name="Visual Studio Code" version="1.106.0" ua="agent/1.0 (contact <email>)" bytes=233680 path=/mcp');
    expect(fullListLogLine({ listBytes: 50000, clientName: 'n'.repeat(500) }).length).toBeLessThan(400);
  });

  it('handler: a session served the full catalog logs its name, version and UA once; a lean session logs nothing', async () => {
    const lines = [];
    const orig = console.log;
    console.log = (...a) => { lines.push(a.join(' ')); };
    try {
      const i = await post('/mcp', init('acme-agent', '2025-06-18', '4.5.6'), { 'user-agent': 'acme/1.0' });
      const sid = i.headers.get('mcp-session-id');
      await post('/mcp', LIST, { 'user-agent': 'acme/1.0', 'mcp-session-id': sid });
      await post('/mcp', LIST, { 'user-agent': 'acme/1.0', 'mcp-session-id': sid });
      await listAs('vscode', { 'user-agent': 'node' });
      await new Promise((r) => setTimeout(r, 30));
    } finally { console.log = orig; }
    const full = lines.filter((l) => l.startsWith('[list-full]'));
    expect(full.length, full.join('\n')).toBe(1);
    expect(full[0]).toMatch(/^\[list-full\] name="acme-agent" version="4\.5\.6" ua="acme\/1\.0" bytes=\d{5,} path=\/mcp$/);
  });
});
