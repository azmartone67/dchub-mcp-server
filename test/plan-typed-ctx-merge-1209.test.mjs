// Residual of Grok #762 item 1c (after 280ac2ee): execute_plan read `userCtx` from `a.context` BEFORE the typed top-level
// params (market, capacity_mw, iso, state, lat, lon) were merged into a NEW context object. The planner saw the merged
// context, execution kept the stale one: a top-level market never reached the run's constraint slug or the per-step
// user overrides, and with context.market AND a top-level market the steps carried the overridden context.market while
// the DCPI step ran the top-level one. The schema: "user-supplied values beat minted ones. The typed top-level params
// below are merged into this and WIN on conflict." Real handler over HTTP, stub backend, no network.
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

const PRO = 'dch_live_planctxmerge1209';
const ROWS = Array.from({ length: 3 }, (_, i) => ({
  id: 1000 + i, name: `Facility ${i}`, provider: 'Operator', city: 'Ashburn', state: 'VA', country: 'US',
  lat: 39 + i / 1000, lon: -77 - i / 1000, capacity_mw: 10 + i,
  note: 'x'.repeat(120),
}));

let S, PORT, httpServer, stub, prevBase;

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
            ? { valid: true, tier: 'pro', developer_id: 'dev_ctxmerge', email: 'g@example.com' }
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
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
});

afterAll(async () => {
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE;
  else process.env.DCHUB_API_BASE = prevBase;
  net.Socket.prototype.connect = realConnect;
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

const PLAYBOOK = 'Evaluate a 200 MW data center site in Virginia (PJM)';
async function plan(args) {
  const r = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_plan', arguments: args } },
    { authorization: `Bearer ${PRO}`, 'user-agent': 'dchub-qa-readonly/ctx-merge', 'x-dchub-qa': '1' });
  const sc = r.json && r.json.result && r.json.result.structuredContent;
  expect(sc, JSON.stringify(r.json).slice(0, 400)).toBeTruthy();
  return sc.executed || [];
}
const dcpiArgs = (ex) => (ex.find((e) => e.tool === 'get_market_dcpi_rank') || {}).args || {};
const marketsCarried = (ex) => [...new Set(ex.map((e) => e.args && e.args.market).filter(Boolean))];

describe('execute_plan: the typed top-level params reach execution and win over context', () => {
  it('top-level market only: the DCPI step and every step override carry the pinned market', async () => {
    const ex = await plan({ intent: PLAYBOOK, market: 'richmond' });
    expect(dcpiArgs(ex).market_slug).toBe('richmond');
    expect(marketsCarried(ex)).toEqual(['richmond']);
  });
  it('context.market and a top-level market: the top-level one wins everywhere', async () => {
    const ex = await plan({ intent: PLAYBOOK, market: 'richmond', context: { market: 'ashburn' } });
    expect(dcpiArgs(ex).market_slug).toBe('richmond');
    expect(marketsCarried(ex)).toEqual(['richmond']);
  });
  it('context.market alone still pins the run, as before', async () => {
    const ex = await plan({ intent: PLAYBOOK, context: { market: 'ashburn' } });
    expect(dcpiArgs(ex).market_slug).toBe('ashburn');
    expect(marketsCarried(ex)).toEqual(['ashburn']);
  });
  it('kill switch DCHUB_PLAN_TYPED_CTX_EXEC=0: the context as sent, as before', async () => {
    process.env.DCHUB_PLAN_TYPED_CTX_EXEC = '0';
    try {
      const ex = await plan({ intent: PLAYBOOK, market: 'richmond', context: { market: 'ashburn' } });
      expect(marketsCarried(ex)).toEqual(['ashburn']);
    } finally { delete process.env.DCHUB_PLAN_TYPED_CTX_EXEC; }
  });
  it('no outbound network', () => { expect(foreign).toEqual([]); });
});
