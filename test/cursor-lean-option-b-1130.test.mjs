// cursor-lean-option-b-1130.test.mjs: owner 2026-11-30 option B (Brain client-drop paste, 2026-11-29). Cursor
// (cursor, cursor-vscode, "Cursor") gets the light list on bare /mcp again: <= 32 KB with execute_plan first. It is a
// listing scope only: a tools/call of a tool NOT on the light list still runs. discover_tools stays on the list. Grok,
// claude-ai and an unknown client keep the full catalog. The flags are left as production has them except
// DCHUB_LEAN_LIST_DEFAULT, which is exercised both ways (Cursor must be lean without it: it rides
// DCHUB_LIGHT_FOR_HOSTS, default on).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';
import { mintSessionId, clientNameFromSid } from '../lib/session-client-tag.mjs';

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
const KEYS = ['DCHUB_LEAN_LIST_DEFAULT', 'DCHUB_GENERIC_LIGHT_LIST', 'DCHUB_LIGHT_FOR_HOSTS', 'DCHUB_MCP_LIGHT_LIST_DISABLE'];
const prev = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
beforeAll(async () => {
  for (const k of KEYS) delete process.env[k];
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
  for (const k of KEYS) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
  net.Socket.prototype.connect = realConnect;
});
afterEach(() => { for (const k of KEYS) delete process.env[k]; });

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
  return { status: res.status, raw, json, sid: res.headers.get('mcp-session-id') };
}
const init = (name) => ({ jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1.0' } } });
async function session(name, headers = {}) {
  const i = await post('/mcp', init(name), headers);
  expect(i.status, name).toBe(200);
  await post('/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, { ...headers, 'mcp-session-id': i.sid });
  return { ...headers, 'mcp-session-id': i.sid };
}
async function listAs(name, headers = {}) {
  const h = await session(name, headers);
  const r = await post('/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, h);
  expect(r.status, name).toBe(200);
  return { names: r.json.result.tools.map((t) => t.name), bytes: Buffer.byteLength(r.raw), h };
}

const CURSOR = [['cursor-vscode', {}], ['Cursor', {}], ['cursor', { 'user-agent': 'Cursor/2.1.0' }], ['cursor-vscode', { 'user-agent': 'node' }]];
const FULL = [['grok', { 'user-agent': 'grok-mcp/1.0' }], ['claude-ai', { 'user-agent': 'Claude-User' }], ['acme-agent', { 'user-agent': 'acme/1.0' }]];

describe('Cursor is on the light list again on bare /mcp (option B, 2026-11-30)', () => {
  for (const lean of ['', '1']) {
    it(`each Cursor name gets <= 32 KB with execute_plan first and discover_tools listed (DCHUB_LEAN_LIST_DEFAULT='${lean}')`, async () => {
      if (lean) process.env.DCHUB_LEAN_LIST_DEFAULT = lean;
      for (const [name, h] of CURSOR) {
        const { names, bytes } = await listAs(name, h);
        expect(names[0], name).toBe('execute_plan');
        expect(names, name).toContain('discover_tools');
        expect(names.length, name).toBeLessThanOrEqual(12);
        expect(bytes, name).toBeLessThanOrEqual(32768);
      }
    });
  }

  it('NEGATIVE: Grok, claude-ai and an unknown client still get the full catalog', async () => {
    for (const [name, h] of FULL) {
      const { names, bytes } = await listAs(name, h);
      expect(names.length, name).toBeGreaterThan(80);
      expect(bytes, name).toBeGreaterThan(32768);
    }
  });

  it('a listing scope, not an entitlement scope: Cursor can call a tool that is not on its list', async () => {
    const { names, h } = await listAs('cursor-vscode');
    expect(names).not.toContain('get_news');
    const r = await post('/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_news', arguments: {} } }, h);
    expect(r.status).toBe(200);
    expect(r.json.error, JSON.stringify(r.json.error)).toBeUndefined();
    expect(Array.isArray(r.json.result.content)).toBe(true);
    expect(JSON.stringify(r.json.result)).not.toMatch(/unknown tool|not found|method not found/i);
  });

  it('?catalog=full and the kill switches still give Cursor the full catalog', async () => {
    expect(G.lightForRequest({ path: '/mcp', clientName: 'cursor-vscode', env: {} })).toBe(true);
    expect(G.lightForRequest({ path: '/mcp', clientName: 'cursor-vscode', fullCatalog: true, env: {} })).toBe(false);
    expect(G.lightForRequest({ path: '/mcp', clientName: 'cursor-vscode', env: { DCHUB_LIGHT_FOR_HOSTS: '0' } })).toBe(false);
    expect(G.lightForRequest({ path: '/mcp', clientName: 'cursor-vscode', env: { DCHUB_MCP_LIGHT_LIST_DISABLE: '1' } })).toBe(false);
    expect(G.lightForRequest({ path: '/mcp/claude', clientName: 'cursor-vscode', env: {} })).toBe(false);
  });

  it('a second replica: the sid tag minted for a Cursor session reads back as a light identity', () => {
    const env = { DCHUB_INTERNAL_KEY: 'test-secret' };
    for (const name of ['cursor-vscode', 'cursor', 'Cursor']) {
      const token = clientNameFromSid(mintSessionId(name, { env }), { env });
      expect(token, name).toBeTruthy();
      expect(G.lightForRequest({ path: '/mcp', clientName: token, userAgent: 'node', env: {} }), `${name} -> ${token}`).toBe(true);
    }
  });
});
