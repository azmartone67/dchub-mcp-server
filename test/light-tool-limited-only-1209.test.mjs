// Owner 2026-12-09 5:40 PM MST (Grok -> Brain "Jonathan's decisions" item 2): "give the 12-tool light list only to
// clients with tool limits (Cursor). All other named clients, including Claude Code, get the full 99 on /mcp."
// lib/light-profile.mjs toolLimitedLightForRequest + server.mjs _pathPack, flag DCHUB_LIGHT_TOOL_LIMITED_ONLY (default
// on; 0 restores the older CLI / IDE-host / lean-default rules, pinned by the files that set it to 0).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';
import { toolLimitedLightForRequest, isToolLimitedIdentity, lightToolLimitedOnlyOn } from '../lib/light-profile.mjs';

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

const SAVED = ['DCHUB_API_BASE', 'DCHUB_INTERNAL_KEY', 'DCHUB_LEAN_LIST_DEFAULT', 'DCHUB_LIGHT_TOOL_LIMITED_ONLY'];
const prev = Object.fromEntries(SAVED.map((k) => [k, process.env[k]]));
let stub, A, B;

async function listen(mod) {
  const srv = await new Promise((resolve) => { const s = mod.app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { mod, srv, port: srv.address().port };
}

beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      req.on('data', () => {});
      req.on('end', () => { res.setHeader('content-type', 'application/json'); res.statusCode = req.url.includes('session-key') ? 404 : 200; res.end('{}'); });
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  process.env.DCHUB_INTERNAL_KEY = process.env.DCHUB_INTERNAL_KEY || 'test-internal-key-tool-limited';
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  process.env.DCHUB_LEAN_LIST_DEFAULT = '1';   // as production runs (12-09 flags: LEAN_LIST_DEFAULT ON)
  delete process.env.DCHUB_LIGHT_TOOL_LIMITED_ONLY;
  A = await listen(await import('../server.mjs?replica=toollimited-a'));
  B = await listen(await import('../server.mjs?replica=toollimited-b'));
}, 60_000);

afterEach(() => { delete process.env.DCHUB_LIGHT_TOOL_LIMITED_ONLY; });

afterAll(async () => {
  for (const r of [A, B]) await new Promise((done) => (r?.srv ? r.srv.close(done) : done()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  for (const k of SAVED) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
  net.Socket.prototype.connect = realConnect;
});

function parse(raw) {
  const data = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
  return JSON.parse(data);
}

// initialize on `on`, tools/list on `list` (another replica when they differ); returns the tool count.
async function count({ name, ua = 'node', on = A, list = A, query = '' }) {
  const h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': ua };
  const params = { protocolVersion: '2025-06-18', capabilities: {}, ...(name ? { clientInfo: { name, version: '1' } } : {}) };
  const init = await fetch(`http://127.0.0.1:${on.port}/mcp${query}`, { method: 'POST', headers: h,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params }) });
  expect(init.status).toBe(200);
  await init.text();
  const sid = init.headers.get('mcp-session-id');
  const res = await fetch(`http://127.0.0.1:${list.port}/mcp${query}`, { method: 'POST', headers: { ...h, ...(sid ? { 'mcp-session-id': sid } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
  expect(res.status).toBe(200);
  return (parse(await res.text())?.result?.tools || []).length;
}

const LIGHT_MAX = 14;   // 10-12 light tools, +2 key tools when DCHUB_W2K_LEAN_KEY_TOOLS is on
const FULL_MIN = 90;

const CURSOR = [
  { name: 'cursor-vscode' }, { name: 'cursor' }, { name: 'Cursor' }, { name: 'cursor-vscode/1.2.0' },
  { name: '', ua: 'Cursor/1.7.0 (darwin arm64)' },
];
const FULL_NOW = [
  { name: 'claude-code' }, { name: '', ua: 'Claude-User (claude-code/2.1.0; +https://support.anthropic.com/)' },
  { name: '', ua: 'claude-code/2.1.0' }, { name: 'codex-mcp-client' }, { name: '', ua: 'copilot-cli/1.0.34' },
  { name: 'gemini-cli-mcp-client' }, { name: 'windsurf-client' }, { name: 'cline-vscode' },
  { name: 'Visual Studio Code' }, { name: 'github-copilot' }, { name: 'opencode' }, { name: 'perplexity-mcp' },
  { name: 'mistral-mcp-client' }, { name: 'claude-ai' }, { name: 'openai-mcp' }, { name: '' },
];
const label = (c) => c.name || c.ua || '(unnamed)';

describe('owner 2026-12-09: on bare /mcp only Cursor gets the light list', () => {
  it('the flag is on by default and off only when set to 0/false/no/off', () => {
    expect(lightToolLimitedOnlyOn({})).toBe(true);
    for (const v of ['0', 'false', 'no', 'off', 'OFF']) expect(lightToolLimitedOnlyOn({ DCHUB_LIGHT_TOOL_LIMITED_ONLY: v }), v).toBe(false);
  });
  it('rule level: Cursor names and the Cursor UA match; no other client does', () => {
    for (const c of CURSOR) expect(isToolLimitedIdentity({ clientName: c.name, userAgent: c.ua }), label(c)).toBe(true);
    for (const c of FULL_NOW) expect(isToolLimitedIdentity({ clientName: c.name, userAgent: c.ua }), label(c)).toBe(false);
    expect(toolLimitedLightForRequest({ path: '/mcp', clientName: 'cursor-vscode', env: {} })).toBe(true);
    expect(toolLimitedLightForRequest({ path: '/mcp', clientName: 'cursor-vscode', fullCatalog: true, env: {} })).toBe(false);
    expect(toolLimitedLightForRequest({ path: '/mcp/core', clientName: 'cursor-vscode', env: {} })).toBe(false);
    expect(toolLimitedLightForRequest({ path: '/mcp', clientName: 'cursor-vscode', env: { DCHUB_MCP_LIGHT_LIST_DISABLE: '1' } })).toBe(false);
    expect(toolLimitedLightForRequest({ path: '/mcp', clientName: 'cursor-vscode', env: { DCHUB_LIGHT_FOR_HOSTS: '0' } })).toBe(false);
  });
  it('handler: every Cursor identity gets the light list, on the same replica and on another one', async () => {
    for (const c of CURSOR) {
      const n = await count(c);
      expect(n, label(c)).toBeGreaterThan(0);
      expect(n, label(c)).toBeLessThanOrEqual(LIGHT_MAX);
    }
    const other = await count({ name: 'cursor-vscode', on: A, list: B });
    expect(other).toBeGreaterThan(0);
    expect(other).toBeLessThanOrEqual(LIGHT_MAX);
  });
  it('handler: Claude Code and every other named client get the full catalog on /mcp', async () => {
    for (const c of FULL_NOW) expect(await count(c), label(c)).toBeGreaterThanOrEqual(FULL_MIN);
  });
  it('?catalog=full still gives Cursor the full catalog', async () => {
    expect(await count({ name: 'cursor-vscode', query: '?catalog=full' })).toBeGreaterThanOrEqual(FULL_MIN);
  });
  it('CONTROL: DCHUB_LIGHT_TOOL_LIMITED_ONLY=0 puts Claude Code back on the light list (this suite can fail)', async () => {
    process.env.DCHUB_LIGHT_TOOL_LIMITED_ONLY = '0';
    expect(await count({ name: 'claude-code' })).toBeLessThanOrEqual(LIGHT_MAX);
    expect(await count({ name: 'Visual Studio Code' })).toBeLessThanOrEqual(LIGHT_MAX);
  });
});
