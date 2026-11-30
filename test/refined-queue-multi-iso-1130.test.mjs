// 2026-11-30: get_refined_queue's iso takes a comma-separated union (iso=ERCOT,PJM),
// as its own schema says and the backend serves, but the handler checked the whole
// string as one ISO and answered invalid_iso. Each ISO is now judged alone.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';

const K_DEV = 'dch_live_multiiso_devel01';
const KEY_TIER = { [K_DEV]: 'developer' };
const ENV_KEYS = ['DCHUB_API_BASE', 'DCHUB_INTERNAL_KEY'];
const prevEnv = {};
const NOTE_PJM = "PJM: queue_date is the date the request entered the queue ('Submitted Date' in the PJM file), not a commercial-operation date.";
const NOTE_MISO = 'MISO: queue_date is the date the request entered the queue, not a commercial-operation date.';
const row = (iso, i, note) => ({
  project_name: `${iso} Project ${i}`, queue_id: `${iso}-${i}`, iso, state: i % 2 ? 'PA' : 'OH', county: `County ${i}`,
  fuel_type: 'Natural Gas', capacity_mw: 100 * i, queue_status: 'Active', queue_date: `2026-0${i}-01`,
  queue_entry_date: `2026-0${i}-01`, queue_date_basis: 'queue_entry_date', expected_cod: null,
  expected_cod_basis: 'not_loaded', queue_date_note: note, estimated_ttp_months: 40, fuel_class: 'firm/baseload-capable',
  v: 'published', lat: 40 + i / 10, lng: -80 - i / 10, fiber_km: 5 * i, coordinate_precision: 'county_centroid',
  snapshot_id: 'snap_2026-11-30', expires_at: '2026-12-07T00:00:00+00:00',
});
const RESULTS = [row('PJM', 1, NOTE_PJM), row('PJM', 2, NOTE_PJM), row('PJM', 3, NOTE_PJM),
  row('MISO', 4, NOTE_MISO), row('MISO', 5, NOTE_MISO)];

let S, PORT, httpServer, stub;
let seen = [];

function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (_) { resolve({}); } });
  });
}

beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer(async (req, res) => {
      const u = new URL(req.url, 'http://_');
      res.setHeader('content-type', 'application/json');
      if (u.pathname === '/api/v1/keys/validate') {
        const key = (await readBody(req)).api_key || '';
        res.end(JSON.stringify(KEY_TIER[key]
          ? { valid: true, tier: KEY_TIER[key], developer_id: 'dev_multiiso', email: null }
          : { valid: false, tier: 'free' }));
        return;
      }
      if (u.pathname === '/api/v1/mcp/trial-check') { res.end(JSON.stringify({ trial_used: true, prior_calls: 1 })); return; }
      if (u.pathname === '/api/v1/mcp/credits/balance') { res.end(JSON.stringify({ credits: 0, had_pack: false })); return; }
      if (u.pathname === '/api/v1/interconnection-queue/refined') {
        seen.push(Object.fromEntries(u.searchParams.entries()));
        res.end(JSON.stringify({
          _entity: 'queue_results', ok: true, count_returned: RESULTS.length, count_total_matching: RESULTS.length,
          results: RESULTS, summary: { by_iso: { PJM: 3, MISO: 2 } }, source_as_of: '2026-11-30',
        }));
        return;
      }
      res.end('{}');
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  for (const k of ENV_KEYS) prevEnv[k] = process.env[k];
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  process.env.DCHUB_INTERNAL_KEY = 'test-internal-key-not-a-real-secret';
  S = await import('../server.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
});

afterAll(async () => {
  await new Promise((resolve) => (httpServer ? httpServer.close(resolve) : resolve()));
  await new Promise((resolve) => (stub ? stub.close(resolve) : resolve()));
  for (const k of ENV_KEYS) { if (prevEnv[k] === undefined) delete process.env[k]; else process.env[k] = prevEnv[k]; }
});

async function post(headers, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  const json = raw.includes('data: ')
    ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('')
    : raw;
  return { headers: res.headers, json };
}

let ipN = 0;
async function openSession(headers = {}) {
  const h0 = { ...headers, 'x-forwarded-for': `10.79.${Math.floor(++ipN / 250)}.${(ipN % 250) + 1}` };
  const init = await post(h0, {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'multiiso-test', version: '1.0' } },
  });
  const sid = init.headers.get('mcp-session-id');
  const h = sid ? { ...h0, 'mcp-session-id': sid } : h0;
  await post(h, { jsonrpc: '2.0', method: 'notifications/initialized' });
  let id = 1;
  return {
    async call(name, args) {
      id += 1;
      seen = [];
      const { json } = await post(h, { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
      const r = JSON.parse(json).result || {};
      return { r, sc: r.structuredContent || null, upstream: seen.slice() };
    },
  };
}


const errOf = (r) => JSON.parse(r.content[0].text);
const _isoListError = (...x) => S._isoListError(...x);
const _foldIsoListArg = (...x) => S._foldIsoListArg(...x);

describe('_isoListError / _foldIsoListArg (pure)', () => {
  it('a union of valid ISOs passes, in any spacing or separator', () => {
    for (const v of ['ERCOT,PJM', 'ERCOT, PJM', 'ercot;pjm', 'PJM,MISO,ISO-NE', 'NEISO,PJM']) {
      expect(_isoListError(v, 'get_refined_queue')).toBeNull();
    }
  });
  it('a single ISO behaves as before', () => {
    expect(_isoListError('PJM', 'get_refined_queue')).toBeNull();
    const e = errOf(_isoListError('ZZZ', 'get_refined_queue'));
    expect(e.error).toBe('invalid_iso');
    expect(e.detail).toContain('iso="ZZZ"');
  });
  it('one unknown ISO in a union is the error, named alone', () => {
    const e = errOf(_isoListError('ERCOT,WECC', 'get_refined_queue'));
    expect(e.error).toBe('invalid_iso');
    expect(e.detail).toContain('iso="WECC"');
  });
  it('folds NEISO inside a union and leaves the rest as given', () => {
    expect(_foldIsoListArg({ iso: 'PJM, NEISO', limit: 3 })).toEqual({ iso: 'PJM,ISONE', limit: 3 });
    const one = { iso: 'PJM' };
    expect(_foldIsoListArg(one)).toBe(one);
  });
});

describe('get_refined_queue iso union, end to end', () => {
  it('iso=ERCOT,PJM reaches the backend as the union and answers', async () => {
    const s = await openSession({ 'x-api-key': K_DEV });
    const { r, sc, upstream } = await s.call('get_refined_queue', { iso: 'ERCOT,PJM', limit: 5 });
    expect(r.isError).toBeFalsy();
    expect(upstream.length).toBe(1);
    expect(upstream[0].iso).toBe('ERCOT,PJM');
    expect(sc.results.length).toBeGreaterThan(0);
  });
  it('a typo suggestion keeps the other ISOs (iso=ERCOT,PJMM -> ERCOT,PJM)', async () => {
    const s = await openSession({ 'x-api-key': K_DEV });
    const { r, upstream } = await s.call('get_refined_queue', { iso: 'ERCOT,PJMM' });
    expect(r.isError).toBe(true);
    expect(upstream.length).toBe(0);
    expect(r.structuredContent._error_mitigation.suggested_params).toEqual({ iso: 'ERCOT,PJM' });
  });
  it('iso=ERCOT,WECC is refused before any backend call', async () => {
    const s = await openSession({ 'x-api-key': K_DEV });
    const { r, upstream } = await s.call('get_refined_queue', { iso: 'ERCOT,WECC' });
    expect(r.isError).toBe(true);
    expect(upstream.length).toBe(0);
  });
});
