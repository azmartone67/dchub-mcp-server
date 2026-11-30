// refined-queue-compact-rows-1130.test.mjs
//
// Mistral evaluator 2026-11-29 (token economy): get_refined_queue repeated the same
// provenance and deprecation text on every row. compact=true says a repeated value once
// (row_defaults, row_defaults_by_iso); fields=a,b keeps the named row fields.
//
// Through the real express app with a stub backend. What this pins:
//   * lossless: every compacted row, rebuilt as {...row_defaults, ...row_defaults_by_iso[iso], ...row},
//     equals the row the plain call returned, for a paid key AND an anonymous caller;
//   * the backend never receives compact or fields (this server masks rows after the backend
//     answers; a backend-side compaction would move fields out of reach of those masks);
//   * a withheld field (MISO identity hold, null + marker) stays on its row;
//   * without the arguments the answer is unchanged.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { compactRows, compactBody } from '../lib/compact-rows.mjs';

const K_DEV = 'dch_live_compact_devel0001';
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
          ? { valid: true, tier: KEY_TIER[key], developer_id: 'dev_compact', email: null }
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
  const h0 = { ...headers, 'x-forwarded-for': `10.78.${Math.floor(++ipN / 250)}.${(ipN % 250) + 1}` };
  const init = await post(h0, {
    jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'compact-test', version: '1.0' } },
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

const rebuild = (sc) => sc.results.map((r) => ({
  ...(sc.row_defaults || {}), ...((sc.row_defaults_by_iso || {})[r.iso] || {}), ...r,
}));
const canon = (rows) => JSON.stringify(rows.map((r) => Object.keys(r).sort().reduce((o, k) => { o[k] = r[k]; return o; }, {})));

describe('get_refined_queue compact=true', () => {
  for (const [label, headers] of [['developer key', { 'x-api-key': K_DEV }]]) {
    it(`${label}: the compacted rows rebuild to exactly the plain answer's rows`, async () => {
      const s = await openSession(headers);
      const plain = await s.call('get_refined_queue', { limit: 20 });
      const comp = await s.call('get_refined_queue', { limit: 20, compact: true });
      expect(plain.sc && Array.isArray(plain.sc.results), `${label}: no rows came back (vacuous)`).toBe(true);
      expect(plain.sc.results.length, `${label}: need several rows over two ISOs`).toBeGreaterThan(1);
      expect(comp.sc._compact, `${label}: compact did not run`).toBeTruthy();
      expect(canon(rebuild(comp.sc))).toBe(canon(plain.sc.results));
      expect(comp.sc._compact.row_bytes_after).toBeLessThan(comp.sc._compact.row_bytes_before);
      // the backend never sees the two arguments
      expect(comp.upstream.length).toBe(1);
      expect(comp.upstream[0]).not.toHaveProperty('compact');
      expect(comp.upstream[0]).not.toHaveProperty('fields');
      // the text block carries the same compacted rows as structuredContent
      const t0 = (comp.r.content || [])[0];
      expect(t0 && t0.type).toBe('text');
      expect(t0.text).toContain('"_compact"');
      expect(t0.text).not.toContain(NOTE_PJM.slice(0, 40) + '","fuel_type');
    });
  }

  it('anonymous: the walled preview (isError) is left exactly as it was', async () => {
    const s = await openSession();
    const plain = await s.call('get_refined_queue', { limit: 20 });
    const comp = await s.call('get_refined_queue', { limit: 20, compact: true });
    expect(plain.r.isError, 'the anonymous answer is no longer a walled preview: revisit this case').toBe(true);
    expect(comp.sc).not.toHaveProperty('_compact');
    expect(canon(comp.sc.results)).toBe(canon(plain.sc.results));
    expect(comp.upstream[0]).not.toHaveProperty('compact');
  });

  it('the repeated per-ISO note is said once per ISO', async () => {
    const s = await openSession({ 'x-api-key': K_DEV });
    const comp = await s.call('get_refined_queue', { limit: 20, compact: true });
    expect(comp.sc.row_defaults_by_iso.PJM.queue_date_note).toBe(NOTE_PJM);
    expect(comp.sc.row_defaults_by_iso.MISO.queue_date_note).toBe(NOTE_MISO);
    expect(comp.sc.results.every((r) => !('queue_date_note' in r))).toBe(true);
  });

  it('fields keeps only the named row fields (plus iso) and names the unknown ones', async () => {
    const s = await openSession({ 'x-api-key': K_DEV });
    const out = await s.call('get_refined_queue', { limit: 20, fields: 'project_name,capacity_mw,nope' });
    for (const r of out.sc.results) expect(Object.keys(r).sort()).toEqual(['capacity_mw', 'iso', 'project_name']);
    expect(out.sc._compact.fields_unknown).toEqual(['nope']);
    expect(out.upstream[0]).not.toHaveProperty('fields');
  });

  it('without compact or fields the answer carries no compact keys', async () => {
    const s = await openSession({ 'x-api-key': K_DEV });
    const out = await s.call('get_refined_queue', { limit: 20 });
    expect(out.sc).not.toHaveProperty('_compact');
    expect(out.sc).not.toHaveProperty('row_defaults');
    expect(out.sc.results[0]).toHaveProperty('queue_date_note');
  });
});

describe('compactRows (pure)', () => {
  it('never adds a key a row lacked: null on one row and absent on another are not equal', () => {
    const { rows, defaults } = compactRows([{ iso: 'PJM', c: null }, { iso: 'PJM' }]);
    expect(defaults).toEqual({});
    expect(rows).toEqual([{ iso: 'PJM', c: null }, { iso: 'PJM' }]);
  });
  it('an identity-held row keeps its nulls and markers; nothing identity-related moves', () => {
    const held = (i) => ({ iso: 'MISO', project_name: null, queue_id: null, _project_name_in_pro: true, _queue_id_in_pro: true,
      identity_withheld: ['project_name', 'queue_id'], identity_withheld_reason: 'terms', v: 'published', n: i });
    const out = compactBody({ results: [held(1), held(2), { iso: 'PJM', project_name: 'A', queue_id: 'P-1', v: 'published', n: 3 }] },
      { compact: true });
    for (const r of out.results.filter((x) => x.iso === 'MISO')) {
      expect(r).toMatchObject({ project_name: null, queue_id: null, _project_name_in_pro: true,
        identity_withheld: ['project_name', 'queue_id'], identity_withheld_reason: 'terms' });
    }
    const moved = { ...(out.row_defaults || {}), ...((out.row_defaults_by_iso || {}).MISO || {}) };
    for (const k of ['project_name', 'queue_id', 'identity_withheld', 'identity_withheld_reason', '_project_name_in_pro']) {
      expect(moved).not.toHaveProperty(k);
    }
    expect(out.row_defaults).toEqual({ v: 'published' });
  });
  it('keys starting with "_" and locked fields never move', () => {
    const body = { _locked_fields: ['county'], results: [
      { iso: 'PJM', county: null, _county_in_pro: true, v: 'p' }, { iso: 'PJM', county: null, _county_in_pro: true, v: 'p' }] };
    const out = compactBody(body, { compact: true });
    expect(out.row_defaults).toEqual({ v: 'p' });
    expect(out.results.every((r) => r.county === null && r._county_in_pro === true)).toBe(true);
  });
});

describe('compactRows: a field only some ISOs carry (mixed result)', () => {
  const rebuild = ({ rows, defaults, byGroup }) => rows.map((r) => ({ ...defaults, ...(byGroup[String(r.iso)] || {}), ...r }));
  const canon = (x) => JSON.stringify(x.map((r) => Object.fromEntries(Object.entries(r).sort())));
  it("ERCOT's provenance is said once for ERCOT even though PJM rows lack it; a one-row group keeps its fields", () => {
    const prov = { source: 'ERCOTQueue', basis_class: { cod: 'derived' } };
    const input = [{ iso: 'ERCOT', q: 1, ercotqueue_provenance: prov }, { iso: 'ERCOT', q: 2, ercotqueue_provenance: prov },
      { iso: 'PJM', q: 3, note: 'p' }, { iso: 'PJM', q: 4, note: 'p' }, { iso: 'CAISO', q: 5, solo: 'c' }];
    const out = compactRows(input);
    expect(out.byGroup.ERCOT).toEqual({ ercotqueue_provenance: prov });
    expect(out.byGroup.PJM).toEqual({ note: 'p' });
    expect(out.byGroup.CAISO).toBeUndefined();
    expect(out.rows[4]).toEqual({ iso: 'CAISO', q: 5, solo: 'c' });
    expect(out.rows.some((r) => 'ercotqueue_provenance' in r)).toBe(false);
    expect(canon(rebuild(out))).toBe(canon(input));
  });
  it('an unenriched ERCOT row blocks the move for ERCOT only', () => {
    const prov = { source: 'ERCOTQueue' };
    const input = [{ iso: 'ERCOT', q: 1, ercotqueue_provenance: prov }, { iso: 'ERCOT', q: 2 },
      { iso: 'PJM', q: 3, note: 'p' }, { iso: 'PJM', q: 4, note: 'p' }];
    const out = compactRows(input);
    expect(out.byGroup.ERCOT).toBeUndefined();
    expect(out.rows[0].ercotqueue_provenance).toEqual(prov);
    expect('ercotqueue_provenance' in out.rows[1]).toBe(false);
    expect(out.byGroup.PJM).toEqual({ note: 'p' });
    expect(canon(rebuild(out))).toBe(canon(input));
  });
  it('is lossless on random mixed rows', () => {
    let seed = 1130; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    for (let t = 0; t < 400; t++) {
      const input = Array.from({ length: 2 + Math.floor(rnd() * 8) }, () => {
        const r = { iso: pick(['ERCOT', 'PJM', 'CAISO']) };
        for (const f of 'abcde') if (rnd() < 0.7) r[f] = pick([null, 0, 1, 'x', { k: 1 }]);
        return r;
      });
      expect(canon(rebuild(compactRows(input)))).toBe(canon(input));
    }
  });
});
