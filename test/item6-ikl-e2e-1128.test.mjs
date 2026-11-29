// item6-ikl-e2e-1128.test.mjs — item 6 i, k and l through the real /mcp execute_plan handler (every step a real
// loopback) against a stub backend that answers with trimmed live bodies (2026-11-28). It proves the answer builders
// are wired into execute_plan, not only correct on their own (test/item6-ikl-1128.test.mjs).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';
import { readFileSync } from 'node:fs';

const FX = JSON.parse(readFileSync(new URL('./fixtures/item6-ikl-live-1128.json', import.meta.url), 'utf8'));
const body = (tool) => (FX.l_keyed.find((e) => e.tool === tool) || {}).result || {};
const SECRET = 'item6-ikl-e2e-internal-key-not-real';
let stub, httpServer, PORT;
const freePort = () => new Promise((resolve) => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      const u = new URL(req.url, 'http://stub');
      const p = u.pathname;
      const send = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (p === '/api/v1/site-planner/disaster-risk') return send({ success: true, ...body('get_disaster_risk') });
      if (p === '/api/v1/site-planner/climate-intel') return send({ success: true, ...body('get_climate_intel') });
      if (p === '/api/v1/water/drought') return send({ success: true, ...body('get_water_risk') });
      if (p === '/api/v1/rag/search') return send({ ok: true, ...FX.i_search_keyed });
      if (p === '/api/v1/dcpi/scores/atlanta') return send({ market_slug: 'atlanta', verdict: 'AVOID', composite_score: 20.7, computed_at: '2026-11-28T00:00:00Z' });
      if (p === '/api/v1/facilities') {
        const q = u.searchParams.get('q') || u.searchParams.get('query') || '';
        const rows = /atlanta/i.test(q) ? [{ slug: 'qts-atlanta-metro-1a2b3c4d', name: 'QTS Atlanta Metro', city: 'Atlanta', state: 'GA', as_of: '2026-11-27' }] : [];
        return send({ success: true, total_matching: rows.length ? 120 : 0, data: rows });
      }
      if (p.startsWith('/api/v1/mcp/full-cap/')) return send({ ok: false });
      return send({});
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  process.env.DCHUB_INTERNAL_KEY = SECRET;
  process.env.DCHUB_PLAN_COMPACT = '0';
  process.env.PORT = String(await freePort());
  const S = await import('../server.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(Number(process.env.PORT), '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) => (httpServer ? httpServer.close(resolve) : resolve()));
  await new Promise((resolve) => (stub ? stub.close(resolve) : resolve()));
});

async function post(headers, b) {
  const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'Mozilla/5.0', ...headers },
    body: JSON.stringify(b) });
  const raw = await res.text();
  return raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
}
let ipN = 60;
async function plan(args) {
  const h0 = { 'x-forwarded-for': `198.18.93.${ipN++}` };
  const init = await fetch(`http://127.0.0.1:${PORT}/mcp`, { method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'Mozilla/5.0', ...h0 },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cursor', version: '1.0' } } }) });
  await init.text();
  const sid = init.headers.get('mcp-session-id');
  const h = { ...h0, ...(sid ? { 'mcp-session-id': sid } : {}) };
  if (sid) await post(h, { jsonrpc: '2.0', method: 'notifications/initialized' });
  const r = JSON.parse(await post(h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'execute_plan', arguments: args } })).result;
  return { sc: r.structuredContent || JSON.parse(r.content[r.content.length - 1].text), lead: r.content[0].text };
}

describe('item 6 i/k/l through execute_plan', () => {
  it('l: the hazard plan leads with a flood, a water and a climate figure', async () => {
    const { sc, lead } = await plan({ intent: 'Flood, water and climate risk for a data center site at 39.04, -77.49' });
    expect(sc.intent_class).toBe('water_climate');
    expect(sc.intent_answer && sc.intent_answer.kind).toBe('water_climate');
    expect(lead).toMatch(/Flood: FEMA flood zone X at the point/);
    expect(lead).not.toMatch(/no figure in them could be summarised/);
    expect(JSON.stringify(sc)).not.toMatch(/no geography bound/);
  }, 120_000);

  it('k: the Atlanta availability plan leads with the facility, then the no-feed line, then the verdict', async () => {
    const { sc } = await plan({ intent: 'What colocation is available right now in Atlanta?' });
    expect(sc.intent_class).toBe('colocation');
    const h = sc.intent_answer.headline;
    expect(h.indexOf('QTS Atlanta Metro')).toBeGreaterThanOrEqual(0);
    expect(h.indexOf('DC Hub has no live availability feed')).toBeGreaterThan(h.indexOf('QTS Atlanta Metro'));
    expect(h.indexOf('AVOID')).toBeGreaterThan(h.indexOf('DC Hub has no live availability feed'));
    expect(sc.dcpi_verdict && sc.dcpi_verdict.instruction).toMatch(/^State the facility list and the no-live-availability line first/);
  }, 120_000);

  it('i: the Northern Virginia policy plan reads semantic_search and leads with the newest dated items', async () => {
    const { sc, lead } = await plan({ intent: 'What changed recently in grid policy and tariffs for large loads in Northern Virginia?' });
    expect(sc.intent_class).toBe('changes_delta');
    expect(sc.executed.map((e) => e.tool)).toContain('semantic_search');
    expect(sc.executed.find((e) => e.tool === 'semantic_search').status).not.toBe('not_allowed');
    expect(sc.intent_answer && sc.intent_answer.kind).toBe('policy_changes');
    expect(lead).toMatch(/Newest policy and tariff items for Northern Virginia/);
    expect(lead).toMatch(/WDBJ7, 2026-11-24/);
  }, 120_000);
});
