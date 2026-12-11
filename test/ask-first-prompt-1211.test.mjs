// Grok product spec 2026-12-11 item 9, DCHUB_ASK_FIRST_V1 (default OFF; lib/ask-first.mjs).
//   . bare /mcp and /mcp/core list an ask-dc-hub prompt (argument: question) that runs the planner;
//   . /mcp/core instructions and the /mcp wire description of execute_plan open with the call-the-planner-first
//     sentence;
//   . flag off: everything byte for byte as before; /mcp/chatgpt and /mcp/claude never list the prompt; tool names and
//     order unchanged. Real handler over HTTP against a local stub backend, no network.
process.env.DCHUB_LIGHT_TOOL_LIMITED_ONLY = '1';
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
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

const FLAG = 'DCHUB_ASK_FIRST_V1';
const SENT = 'For any data center, power, grid, MW, interconnection or fiber question, call execute_plan first.';
let S, CP, LS, PORT, httpServer, stub, prevBase;

beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      let b = '';
      req.on('data', (c) => { b += c; });
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (req.url.startsWith('/api/v1/keys/validate')) { res.end(JSON.stringify({ valid: false, tier: 'free' })); return; }
        if (req.url.startsWith('/api/v1/mcp/session-key')) { res.statusCode = 404; res.end('{}'); return; }
        res.end(JSON.stringify({ success: true, data: [] }));
      });
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  prevBase = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  S = await import('../server.mjs');
  CP = await import('../lib/core-profile.mjs');
  LS = await import('../lib/list-slim.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
});
afterEach(() => { delete process.env[FLAG]; });
afterAll(async () => {
  delete process.env[FLAG];
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prevBase;
  net.Socket.prototype.connect = realConnect;
  expect(foreign).toEqual([]);
});

async function post(path, body, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body) });
  const raw = await res.text();
  const data = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
  let json = null; try { json = JSON.parse(data); } catch (_) {}
  return { headers: res.headers, json };
}
async function session(path, name = 'claude-ai') {
  const init = await post(path, { jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1.0' } } });
  const sid = init.headers.get('mcp-session-id');
  const h = sid ? { 'mcp-session-id': sid } : {};
  await post(path, { jsonrpc: '2.0', method: 'notifications/initialized' }, h);
  return {
    init: init.json && init.json.result,
    prompts: async () => ((await post(path, { jsonrpc: '2.0', id: 2, method: 'prompts/list', params: {} }, h)).json?.result?.prompts || []).map((p) => p.name),
    get: async (pn, args) => (await post(path, { jsonrpc: '2.0', id: 3, method: 'prompts/get', params: { name: pn, arguments: args } }, h)).json,
  };
}
const execPlan = { name: 'execute_plan', description: 'Start here for any data center or energy question. Answers in one call.', inputSchema: { type: 'object', properties: {} } };

describe('flag on', () => {
  it('bare /mcp lists ask-dc-hub, and it hands the question to execute_plan unchanged', async () => {
    process.env[FLAG] = '1';
    const s = await session('/mcp');
    expect(await s.prompts()).toContain('ask-dc-hub');
    const r = await s.get('ask-dc-hub', { question: 'Can I put a 200 MW AI campus in Dallas?' });
    expect(r.result.messages[0].content.text).toMatch(/^Call the DC Hub execute_plan tool with intent set to this question, unchanged: "Can I put a 200 MW AI campus in Dallas\?"/);
  });
  it('/mcp/core lists ask-dc-hub (plan_and_answer) and its instructions open with the sentence', async () => {
    process.env[FLAG] = '1';
    const s = await session('/mcp/core');
    expect(s.init.instructions.startsWith('For any data center, power, grid, MW, interconnection or fiber question, call plan_and_answer (the execute_plan planner) first. ')).toBe(true);
    expect(await s.prompts()).toEqual(['ask-dc-hub']);
    const r = await s.get('ask-dc-hub', { question: 'grid headroom in PJM' });
    expect(r.result.messages[0].content.text).toMatch(/^Call the DC Hub plan_and_answer tool with intent set to this question, unchanged: "grid headroom in PJM"/);
  });
  it('the /mcp wire description of execute_plan opens with the sentence; other tools untouched', () => {
    process.env[FLAG] = '1';
    expect(LS.slimTool(execPlan).description.startsWith(SENT + ' Start here')).toBe(true);
    const other = { ...execPlan, name: 'get_grid_data' };
    expect(LS.slimTool(other).description.startsWith('Start here')).toBe(true);
  });
  it('/mcp/chatgpt and /mcp/claude never list it', async () => {
    process.env[FLAG] = '1';
    for (const p of ['/mcp/chatgpt', '/mcp/claude']) expect(await (await session(p)).prompts(), p).not.toContain('ask-dc-hub');
  });
});

describe('flag off: unchanged', () => {
  it('no ask-dc-hub on bare /mcp or /mcp/core; core instructions are CORE_INSTRUCTIONS', async () => {
    expect(await (await session('/mcp')).prompts()).not.toContain('ask-dc-hub');
    const c = await session('/mcp/core');
    expect(c.init.instructions).toBe(CP.CORE_INSTRUCTIONS);
    expect(await c.prompts()).not.toContain('ask-dc-hub');
  });
  it('execute_plan wire description is as before', () => {
    expect(LS.slimTool(execPlan).description.startsWith('Start here')).toBe(true);
  });
});
