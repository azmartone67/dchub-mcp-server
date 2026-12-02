// Microsoft 365 Copilot connector (ticket 5864963): a keyless /mcp/core call answers even when its shared IP is past
// the anonymous daily wall on the other paths.
//
// Reproduced live 2026-12-02: from an IP past 300 anonymous calls, all five tools Microsoft listed answered 200 with
// null headlines and "request limit reached for this caller". Copilot calls from shared Microsoft addresses, so one
// busy neighbour emptied every reviewer's first call. /mcp/core now counts its own keyless calls.
//
// CONTROL: /mcp with the same count is still walled, and /mcp/core walls once its OWN count passes the limit.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';

const FIVE = [
  ['find_sites', { mode: 'markets', state: 'TX', capacity_mw: 200 }],
  ['rank_markets', { criteria: 'ai_ready', limit: 5 }],
  ['grid_power', { iso: 'ERCOT' }],
  ['plan_and_answer', { intent: 'how soon can a 100 MW load get power in ERCOT' }],
  ['facility_lookup', { state: 'AZ' }],
];
const IP = '203.0.113.77';
const ENV = { DCHUB_ANON_DAILY_CAP: '30', DCHUB_ANON_HARD_WALL_MULT: '10', DCHUB_INTERNAL_KEY: 'test-internal-key-not-a-real-secret' };
let S, PORT, httpServer, stub, dataHits = 0;
const prev = {};

beforeAll(async () => {
  stub = createServer((req, res) => {
    const p = new URL(req.url, 'http://_').pathname;
    res.setHeader('content-type', 'application/json');
    const send = (code, obj) => { res.statusCode = code; res.end(JSON.stringify(obj)); };
    if (p === '/api/v1/mcp/anon-usage') return send(200, { ok: true, count: 999 });
    if (p === '/api/v1/mcp/trial-check') return send(200, { trial_used: false, prior_calls: 0 });
    if (p === '/api/v1/mcp/session-key') return send(404, { error: 'not found' });
    if (p === '/api/v1/keys/auto-mint') return send(503, { ok: false });
    if (p === '/api/v1/keys/validate') return send(200, { valid: false, tier: 'free' });
    if (p === '/api/v1/mcp/credits/balance') return send(200, { credits: 0, had_pack: false });
    if (req.method === 'GET' && p !== '/api/v1/mcp/tool-descriptions') dataHits += 1;
    return send(200, { success: true, count: 1, data: [{ id: 1, name: 'Campus A', capacity_mw: 120 }] });
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  const env = { ...ENV, DCHUB_API_BASE: `http://127.0.0.1:${stub.address().port}` };
  for (const [k, v] of Object.entries(env)) { prev[k] = process.env[k]; process.env[k] = v; }
  S = await import('../server.mjs');
  S._readDeadline.signal = () => AbortSignal.timeout(120_000);
  await new Promise((r) => { httpServer = S.app.listen(0, '127.0.0.1', r); });
  PORT = httpServer.address().port;
}, 60_000);

afterAll(async () => {
  if (httpServer) await new Promise((r) => httpServer.close(r));
  if (stub) await new Promise((r) => stub.close(r));
  for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

async function call(path, name, args) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-forwarded-for': IP },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const raw = await res.text();
  const line = raw.split('\n').filter((l) => l.startsWith('data: ')).pop();
  return { status: res.status, raw, result: JSON.parse(line ? line.slice(6) : raw).result };
}

describe('/mcp/core keyless limit', () => {
  it('CONTROL: the same IP is walled on /mcp', async () => {
    const { raw } = await call('/mcp', 'rank_markets', { criteria: 'ai_ready' });
    expect(raw).toContain('anon_hard_wall');
  }, 120_000);

  it.each(FIVE)('%s answers past the other paths\' wall', async (name, args) => {
    const before = dataHits;
    const { status, result } = await call('/mcp/core', name, args);
    expect(status).toBe(200);
    expect(result.isError).not.toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/rate_limited|request limit reached/);
    expect(dataHits - before, 'the backend was read').toBeGreaterThan(0);
  }, 120_000);

  it('only the caller\'s own request is counted, and the count resets at UTC midnight', async () => {
    expect(S._coreAnonCount(IP)).toBe(FIVE.length);
    const tomorrow = Date.now() + 86_400_000;
    expect(S._coreAnonCount(IP, { now: tomorrow })).toBe(0);
    expect(S._coreAnonCount('')).toBe(0);
  });

  it('/mcp/core still walls an IP past its own limit, without a backend read', async () => {
    for (let i = 0; i < 3001; i++) S._coreAnonCount(IP, { bump: true });
    const before = dataHits;
    const { result } = await call('/mcp/core', 'rank_markets', { criteria: 'ai_ready' });
    expect(JSON.stringify(result)).toContain('rate_limited');
    expect(dataHits - before).toBe(0);
    // Another address is unaffected.
    expect(S._coreAnonCount('198.51.100.9')).toBe(0);
  }, 120_000);
});
