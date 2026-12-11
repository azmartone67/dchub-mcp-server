// gridpass-context-1210.test.mjs — GridPass grid context in execute_plan (owner 2026-12-10, lib/gridpass-context.mjs,
// DCHUB_GRIDPASS_CONTEXT default OFF). Every GridPass reply here comes from a stubbed transport; nothing leaves loopback.
// Pure cases first (flag, allowlist, attribution, no flexibility/cost fields, cache, 429 backoff, failures, US
// cross-check), then execute_plan end to end on a real server.mjs: flag off is byte-identical whatever GridPass would
// return, flag on adds the attributed context, and a failing GridPass leaves the answer exactly as flag off.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GRIDPASS_ALLOWED_TOOLS, GRIDPASS_MCP_URL, GRIDPASS_SITE_URL, GRIDPASS_CACHE_TTL_MS,
  gridpassContextEnabled, callGridpass, gridpassContext, gridpassPlace, gridpassRow,
  _setGridpassTransport, _resetGridpassState, _gridpassBackoffUntil,
} from '../lib/gridpass-context.mjs';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ON = { DCHUB_GRIDPASS_CONTEXT: '1' };

// Shapes copied from the live GridPass replies of 2026-12-10 (grid_get_coverage, grid_search_assets near EC2A).
const COVERAGE = {
  api_version: 'grid-intelligence/1', release_id: 'rel_test', generated_at: '2026-12-10T19:45:07Z',
  imported: [
    { source_id: 'ukpn-heatmap-lpn', state: 'imported', dataset_kind: 'capacity_headroom_snapshot', document_date: null,
      operator: { country: 'GB', id: 'ukpn-lpn', name: 'UK Power Networks' }, directions: ['demand_import'], metrics: ['headroom'] },
    { source_id: 'yonden-jp', state: 'imported', dataset_kind: 'substation_list', document_date: '2026-12-01',
      operator: { country: 'JP', id: 'yonden', name: 'Shikoku' }, directions: ['generation_export'], metrics: ['headroom'] },
    { source_id: 'pge-us-ica', state: 'imported', dataset_kind: 'hosting_capacity', document_date: '2026-11-01',
      operator: { country: 'US', id: 'pge', name: 'PG&E' }, directions: ['demand_import'], metrics: ['headroom'] },
    { source_id: '50hertz-de', state: 'imported', dataset_kind: 'outlook', document_date: null,
      operator: { country: 'DE', id: '50hertz', name: '50Hertz' }, directions: ['demand_import'], metrics: ['congestion_state'] },
  ],
  registry_only: [], warnings: [], attribution: [],
};
const ROW = (over = {}) => ({
  asset_id: 'ga_b52b', name: 'Hearn St 11kV', kind: 'primary_substation',
  operator: 'UK Power Networks, London Power Networks (LPN)', operator_id: 'ukpn-lpn',
  location: { lat: 51.5224, lon: -0.0797, approximate: true },
  evidence: { observation_id: 'obs_29b9', metric: 'headroom', direction: 'demand_import', value_state: 'published',
    value_decimal: '26.7', value_display: '26.70', unit: 'MVA', capacity_basis: 'as_published', season: 'annual',
    target_year: null, upstream_constraint: 'not_published', operator_published_date: '2026-11-30',
    source_id: 'ukpn-heatmap-lpn', locator: { sheet: 'ukpn-heatmap-lpn', cell: 'I71', row: 71 } },
  distance_km: 0.27,
  // Fields GridPass's design / flexibility tools produce. A search row must never carry them into DC Hub's answer.
  flexibility_cost_gbp_per_year: 123456, curtailment_hours: 88, connection_cost_estimate: { gbp: 9_900_000 },
  ...over,
});
const ATTR_UKPN = { source_id: 'ukpn-heatmap-lpn', text: 'Contains data from UK Power Networks, licensed under CC BY 4.0.',
  licence: 'CC-BY-4.0', licence_url: 'https://creativecommons.org/licenses/by/4.0/',
  original_url: 'https://ukpowernetworks.opendatasoft.com/heatmap_lpn.json' };
const SEARCH = (results = [ROW()], attribution = [ATTR_UKPN]) => ({
  api_version: 'grid-intelligence/1', release_id: 'rel_test', generated_at: '2026-12-10T19:45:09Z',
  count: results.length, results, next_cursor: null, warnings: [{ code: 'forecast_not_offer' }], attribution,
});

// A fetch-shaped stub that records every request. reply(name, args) -> structuredContent | {status} | Error.
function stubTransport(reply) {
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, init, body, name: body.params && body.params.name, args: body.params && body.params.arguments });
    const r = await reply(body.params.name, body.params.arguments, init);
    if (r instanceof Error) throw r;
    if (r && r.status) return { status: r.status, ok: r.status < 400, headers: new Map(Object.entries(r.headers || {})), text: async () => r.text || '' };
    const msg = { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify(r) }], isError: false, structuredContent: r } };
    return { status: 200, ok: true, headers: new Map(), text: async () => JSON.stringify(msg) };
  };
  fn.calls = calls;
  return fn;
}
const happy = () => stubTransport((name) => (name === 'grid_get_coverage' ? COVERAGE : name === 'grid_search_assets' ? SEARCH() : { status: 404 }));

const LONDON = { signals: { coords: { lat: 51.5235, lon: -0.0763 } }, geographyScope: { countries: [{ country: 'GB' }] }, executed: [] };

beforeEach(() => { _resetGridpassState(); });
afterEach(() => { _setGridpassTransport(null); _resetGridpassState(); });

describe('GridPass context: flag', () => {
  it('default OFF; on only for 1 / true / yes / on', () => {
    expect(gridpassContextEnabled({})).toBe(false);
    for (const v of ['', '0', 'off', 'false', 'no', 'maybe']) expect(gridpassContextEnabled({ DCHUB_GRIDPASS_CONTEXT: v }), v).toBe(false);
    for (const v of ['1', 'true', 'YES', ' on ']) expect(gridpassContextEnabled({ DCHUB_GRIDPASS_CONTEXT: v }), v).toBe(true);
  });
  it('off: no context and the transport is never touched', async () => {
    const t = happy(); _setGridpassTransport(t);
    expect(await gridpassContext({ ...LONDON, env: {} })).toBeNull();
    expect(await gridpassContext({ ...LONDON, env: { DCHUB_GRIDPASS_CONTEXT: '0' } })).toBeNull();
    expect(t.calls).toEqual([]);
  });
});

describe('GridPass context: read-only allowlist', () => {
  it('exactly the five read-only grid tools', () => {
    expect([...GRIDPASS_ALLOWED_TOOLS].sort()).toEqual(
      ['grid_get_asset', 'grid_get_capacity_history', 'grid_get_coverage', 'grid_get_source', 'grid_search_assets']);
  });
  it.each(['request_free_site_review', 'prepare_site_review', 'evaluate_flexibility', 'design_data_centre',
    'simulate_flexible_connection', 'compare_connection_options', 'grid_prepare_connection_brief', 'grid_compare_assets', 'list_site_templates'])(
    '%s is refused before the transport is touched', async (tool) => {
      const t = happy(); _setGridpassTransport(t);
      await expect(callGridpass(tool, {})).rejects.toThrow(/allowlist/);
      expect(t.calls).toEqual([]);
    });
  it('grid_search_assets needs direction demand_import or generation_export', async () => {
    const t = happy(); _setGridpassTransport(t);
    await expect(callGridpass('grid_search_assets', {})).rejects.toThrow(/direction/);
    await expect(callGridpass('grid_search_assets', { direction: 'storage_import' })).rejects.toThrow(/direction/);
    expect(t.calls).toEqual([]);
    expect(await callGridpass('grid_search_assets', { direction: 'generation_export' })).toMatchObject({ release_id: 'rel_test' });
  });
  it('the module code names no contacting tool outside its comments, and posts only to the GridPass MCP URL as "dchub"', async () => {
    const raw = fs.readFileSync(path.join(HERE, '..', 'lib', 'gridpass-context.mjs'), 'utf8');
    const code = raw.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    expect(code).not.toMatch(/request_free_site_review|prepare_site_review|evaluate_flexibility|simulate_flexible|grid_prepare_connection_brief/);
    const t = happy(); _setGridpassTransport(t);
    await gridpassContext({ ...LONDON, env: ON });
    expect(t.calls.map((c) => c.name)).toEqual(['grid_get_coverage', 'grid_search_assets']);
    for (const c of t.calls) {
      expect(c.url).toBe(GRIDPASS_MCP_URL);
      expect(c.init.method).toBe('POST');
      expect(c.init.headers['user-agent']).toBe('dchub');
      expect(c.body.method).toBe('tools/call');
      expect(JSON.stringify(c.init.headers)).not.toMatch(/x-api-key|authorization/i);   // no user key goes out
    }
    expect(t.calls[1].args).toMatchObject({ direction: 'demand_import', metric: 'headroom', near: { lat: 51.524, lon: -0.076, radius_km: 25 } });
  });
});

describe('GridPass context: attribution on every figure', () => {
  it('each row names operator, dataset, licence, the operator source, the GridPass link and its as-of', async () => {
    _setGridpassTransport(happy());
    const out = await gridpassContext({ ...LONDON, env: ON });
    expect(out).not.toBeNull();
    const f = out.field;
    expect(f).toMatchObject({ name: 'GridPass', role: 'context', scope: 'near_site', country: 'GB', source: GRIDPASS_SITE_URL,
      generated_at: '2026-12-10T19:45:09Z', release_id: 'rel_test' });
    expect(f.rows).toHaveLength(1);
    expect(f.rows[0]).toMatchObject({
      name: 'Hearn St 11kV', value: '26.70', unit: 'MVA', metric: 'headroom', direction: 'demand_import',
      operator: 'UK Power Networks, London Power Networks (LPN)', dataset: 'ukpn-heatmap-lpn', dataset_kind: 'capacity_headroom_snapshot',
      licence: 'CC-BY-4.0', licence_url: 'https://creativecommons.org/licenses/by/4.0/', attribution: ATTR_UKPN.text,
      operator_source_url: ATTR_UKPN.original_url, source_cell: { sheet: 'ukpn-heatmap-lpn', cell: 'I71' },
      as_of: '2026-11-30', as_of_basis: 'operator_published_date', retrieved_at: '2026-12-10T19:45:09Z',
      via: 'GridPass', gridpass_url: GRIDPASS_SITE_URL,
      gridpass_ref: { release_id: 'rel_test', source_id: 'ukpn-heatmap-lpn', asset_id: 'ga_b52b', observation_id: 'obs_29b9' },
    });
    expect(out.sentence).toMatch(/^GRID CONTEXT \(GridPass, not DC Hub data\)/);
    for (const s of ['Hearn St 11kV', '26.70 MVA', 'UK Power Networks', 'dataset ukpn-heatmap-lpn', 'licence CC-BY-4.0', 'as of 2026-11-30', GRIDPASS_SITE_URL,
      'not available capacity, an offer or an approval']) expect(out.sentence).toContain(s);
  });
  it('as-of falls back to the dataset document_date, then to generated_at; an unstated licence drops the row (owner 12-10)', () => {
    const cov = new Map([['ukpn-heatmap-lpn', { document_date: '2026-10-01' }]]);
    const a = new Map([['ukpn-heatmap-lpn', ATTR_UKPN]]);
    const noPub = ROW({ evidence: { ...ROW().evidence, operator_published_date: null } });
    expect(gridpassRow(noPub, { attributionBySource: a, coverageBySource: cov, generatedAt: 'G' })).toMatchObject(
      { as_of: '2026-10-01', as_of_basis: 'operator_published_date', licence: 'CC-BY-4.0' });
    for (const licence of ['unverified', 'Unverified', 'unknown', 'none', ' ']) {
      const u = new Map([['ukpn-heatmap-lpn', { ...ATTR_UKPN, licence }]]);
      expect(gridpassRow(noPub, { attributionBySource: u, coverageBySource: cov, generatedAt: 'G' })).toBeNull();
    }
    expect(gridpassRow(noPub, { attributionBySource: a, coverageBySource: new Map(), generatedAt: '2026-12-10T00:00:00Z' })).toMatchObject(
      { as_of: '2026-12-10T00:00:00Z', as_of_basis: 'gridpass_generated_at' });
  });
  it('a figure that cannot be attributed is not shown (no attribution, no operator, not published)', async () => {
    const a = new Map([['ukpn-heatmap-lpn', ATTR_UKPN]]);
    expect(gridpassRow(ROW(), { attributionBySource: new Map() })).toBeNull();
    expect(gridpassRow(ROW({ operator: '' }), { attributionBySource: a })).toBeNull();
    expect(gridpassRow(ROW({ evidence: { ...ROW().evidence, value_state: 'missing' } }), { attributionBySource: a })).toBeNull();
    _setGridpassTransport(stubTransport((n) => (n === 'grid_get_coverage' ? COVERAGE : SEARCH([ROW()], []))));
    expect(await gridpassContext({ ...LONDON, env: ON })).toBeNull();
  });
  it('no flexibility or cost output passes through as a DC Hub figure', async () => {
    _setGridpassTransport(happy());
    const out = await gridpassContext({ ...LONDON, env: ON });
    const s = JSON.stringify(out);
    expect(s).not.toMatch(/flexib|curtail|cost|123456|9900000/i);
  });
});

describe('GridPass context: cache, 429 backoff, failures', () => {
  it('a result is cached 24 h', async () => {
    const t = happy(); _setGridpassTransport(t);
    const now = Date.UTC(2026, 11, 10);
    await callGridpass('grid_get_coverage', {}, { now });
    await callGridpass('grid_get_coverage', {}, { now: now + GRIDPASS_CACHE_TTL_MS - 1 });
    expect(t.calls).toHaveLength(1);
    await callGridpass('grid_get_coverage', {}, { now: now + GRIDPASS_CACHE_TTL_MS + 1 });
    expect(t.calls).toHaveLength(2);
  });
  it('HTTP 429 backs off (Retry-After honoured): no call until it ends', async () => {
    let limited = true;
    const t = stubTransport(() => (limited ? { status: 429, headers: { 'retry-after': '120' } } : COVERAGE));
    _setGridpassTransport(t);
    const now = Date.UTC(2026, 11, 10);
    expect(await callGridpass('grid_get_coverage', {}, { now })).toBeNull();
    expect(_gridpassBackoffUntil()).toBe(now + 120_000);
    limited = false;
    expect(await callGridpass('grid_get_coverage', {}, { now: now + 119_000 })).toBeNull();
    expect(t.calls).toHaveLength(1);
    expect(await callGridpass('grid_get_coverage', {}, { now: now + 121_000 })).toMatchObject({ release_id: 'rel_test' });
  });
  it.each([
    ['network error', () => new Error('ECONNRESET')],
    ['HTTP 500', () => ({ status: 500 })],
    ['tool error', () => ({ status: 200, text: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [] } }) })],
    ['garbage body', () => ({ status: 200, text: '<html>' })],
  ])('%s: the context is skipped (null), never thrown', async (_l, make) => {
    _setGridpassTransport(stubTransport(make));
    await expect(gridpassContext({ ...LONDON, env: ON })).resolves.toBeNull();
  });
  it('a hung GridPass is cut by the budget', async () => {
    _setGridpassTransport(stubTransport(() => new Promise(() => {})));
    const t0 = Date.now();
    await expect(gridpassContext({ ...LONDON, env: ON, budgetMs: 50 })).resolves.toBeNull();
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('an SSE-framed reply is read too', async () => {
    _setGridpassTransport(async (_u, init) => {
      const id = JSON.parse(init.body).id;
      const msg = { jsonrpc: '2.0', id, result: { structuredContent: COVERAGE, content: [] } };
      return { status: 200, ok: true, headers: new Map(), text: async () => `event: message\ndata: ${JSON.stringify(msg)}\n\n` };
    });
    expect(await callGridpass('grid_get_coverage', {})).toMatchObject({ release_id: 'rel_test' });
  });
});

describe('GridPass context: where it applies', () => {
  const US_PT = { coords: { lat: 37.77, lon: -122.42 }, state: 'CA' };
  it('US: only as a cross-check beside a DC Hub grid / queue read that ran, labelled so', async () => {
    const t = stubTransport((n) => (n === 'grid_get_coverage' ? COVERAGE
      : SEARCH([ROW({ operator: 'PG&E', evidence: { ...ROW().evidence, source_id: 'pge-us-ica' } })], [{ ...ATTR_UKPN, source_id: 'pge-us-ica' }])));
    _setGridpassTransport(t);
    expect(await gridpassContext({ signals: US_PT, executed: [], env: ON })).toBeNull();
    expect(t.calls).toEqual([]);
    const out = await gridpassContext({ signals: US_PT, executed: [{ status: 'executed', tool: 'get_interconnection_queue', args: {} }], env: ON });
    expect(out.field.role).toBe('cross_check');
    expect(out.sentence).toMatch(/^GRID CROSS-CHECK \(GridPass, not DC Hub data; DC Hub's ISO feeds above stay primary\)/);
  });
  it('a country with no imported headroom series is not searched (DE: congestion only; SG: nothing)', async () => {
    const t = happy(); _setGridpassTransport(t);
    expect(await gridpassContext({ geographyScope: { countries: [{ country: 'DE' }] }, env: ON })).toBeNull();
    expect(await gridpassContext({ geographyScope: { countries: [{ country: 'SG' }] }, env: ON })).toBeNull();
    expect(t.calls.map((c) => c.name)).toEqual(['grid_get_coverage']);   // SG is not a context country: no call at all
  });
  it('Japan publishes export headroom only: searched as generation_export and labelled not load', async () => {
    const t = stubTransport((n, a) => (n === 'grid_get_coverage' ? COVERAGE
      : SEARCH([ROW({ name: 'Kochi SS', operator: 'Shikoku', evidence: { ...ROW().evidence, direction: a.direction, unit: 'MW', source_id: 'yonden-jp' } })],
        [{ ...ATTR_UKPN, source_id: 'yonden-jp' }])));
    _setGridpassTransport(t);
    const out = await gridpassContext({ geographyScope: { countries: [{ country: 'JP' }] }, env: ON });
    expect(t.calls[1].args).toMatchObject({ direction: 'generation_export', country: 'JP', sort: 'value_desc' });
    expect(out.field.scope).toBe('country');
    expect(out.sentence).toContain('generation-export headroom (for generators, not load)');
    expect(out.sentence).toContain('country-wide, highest published, not tied to a site');
  });
  it('a search whose only sources have no stated licence adds nothing (owner 2026-12-10)', async () => {
    const t = stubTransport((n, a) => (n === 'grid_get_coverage' ? COVERAGE
      : SEARCH([ROW({ name: 'Kochi SS', operator: 'Shikoku', evidence: { ...ROW().evidence, direction: a.direction, unit: 'MW', source_id: 'yonden-jp' } })],
        [{ ...ATTR_UKPN, source_id: 'yonden-jp', licence: 'unverified' }])));
    _setGridpassTransport(t);
    expect(await gridpassContext({ geographyScope: { countries: [{ country: 'JP' }] }, env: ON })).toBeNull();
  });
  it('place: scope, a non-US market, a geocode or a step point', () => {
    expect(gridpassPlace({ signals: { __outlook: { slug: 'london', iso: 'NGESO', state: 'UK' } } })).toEqual({ point: null, country: 'GB', us: false });
    expect(gridpassPlace({ geocoded: [{ resolved: false, lat: 1, lon: 1 }, { lat: 53.35, lon: -6.26 }], geographyScope: { countries: [{ country: 'IE' }] } }))
      .toEqual({ point: { lat: 53.35, lon: -6.26 }, country: 'IE', us: false });
    expect(gridpassPlace({ executed: [{ status: 'executed', args: { lat: 33.4, lon: -112 } }] })).toMatchObject({ country: 'US', us: true });
    expect(gridpassPlace({ signals: {} })).toBeNull();
  });
});

describe('GridPass context: execute_plan end to end', () => {
  let H, fence;
  const T = { calls: 0, mode: 'happy' };
  const transport = stubTransport((name) => {
    T.calls += 1;
    if (T.mode === 'fail') return new Error('down');
    return name === 'grid_get_coverage' ? COVERAGE : SEARCH();
  });
  const INTENT = 'grid headroom for a 50 MW data center site in the United Kingdom';
  // What differs between two runs of the same call by design (same normaliser as test/wall-paid-line-1121).
  const norm = (r) => JSON.stringify(r)
    .replace(/pr1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, 'RERUN')
    .replace(/https:\/\/dchub\.cloud\/upgrade\/h\/[A-Za-z0-9_.-]+(?:\?[^"\s\\]*)?/g, 'RELAY')
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, 'TS')
    .replace(/(\\?")(ms|elapsed_ms|duration_ms|took_ms|latency_ms)(\\?"):\d+/g, '$1$2$3:0')
    .replace(/(plan|req|sess|run|rp)[-_][A-Za-z0-9]{6,}/g, '$1-ID')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'UUID');
  const prev = process.env.DCHUB_GRIDPASS_CONTEXT;
  beforeAll(async () => { fence = fenceNetwork(); H = await startHarness(); }, 240_000);
  afterAll(async () => {
    if (H) await H.stop(); if (fence) fence.restore();
    if (prev === undefined) delete process.env.DCHUB_GRIDPASS_CONTEXT; else process.env.DCHUB_GRIDPASS_CONTEXT = prev;
  });
  beforeEach(() => { _setGridpassTransport(transport); T.calls = 0; T.mode = 'happy'; });
  const plan = async () => {
    const r = await H.call('/mcp', 'execute_plan', { intent: INTENT }, { 'user-agent': 'test-client', 'x-api-key': PRO_KEY });
    const sc = r.msg.result.structuredContent || JSON.parse(r.msg.result.content[0].text);
    return { result: r.msg.result, sc };
  };
  // The first plans in a fresh server differ from later ones for reasons unrelated to GridPass (a cold cache slims
  // step rows), so comparisons start from a warm server.
  beforeAll(async () => { _setGridpassTransport(transport); delete process.env.DCHUB_GRIDPASS_CONTEXT; await plan(); await plan(); }, 180_000);
  const setFlag = (v) => { if (v === undefined) delete process.env.DCHUB_GRIDPASS_CONTEXT; else process.env.DCHUB_GRIDPASS_CONTEXT = v; };

  it('flag off (unset or 0): byte-identical whatever GridPass would return, and GridPass is never called', async () => {
    setFlag(undefined);
    const a = await plan();
    setFlag('0'); T.mode = 'fail';
    const b = await plan();
    expect(T.calls).toBe(0);
    expect(norm(b.result)).toBe(norm(a.result));
    expect(JSON.stringify(a.result)).not.toMatch(/gridpass/i);
    expect(a.sc.geography_scope && a.sc.geography_scope.countries[0].country, 'the plan did not scope to GB: the absence would be vacuous').toBe('GB');
  }, 120_000);

  it('flag on: the answer carries the attributed GridPass context; a failing GridPass leaves it as flag off', async () => {
    setFlag(undefined);
    const off = await plan();
    setFlag('1');
    const on = await plan();
    expect(T.calls).toBe(2);
    expect(on.sc.gridpass_context).toMatchObject({ name: 'GridPass', role: 'context', country: 'GB', scope: 'country' });
    expect(on.sc.gridpass_context.rows[0]).toMatchObject({ operator: 'UK Power Networks, London Power Networks (LPN)', dataset: 'ukpn-heatmap-lpn',
      licence: 'CC-BY-4.0', as_of: '2026-11-30', gridpass_url: GRIDPASS_SITE_URL });
    expect(on.sc.answer_guide).toContain('GRID CONTEXT (GridPass, not DC Hub data)');
    expect(on.sc.answer_guide.split('GRID CONTEXT (GridPass').length).toBe(2);   // once
    expect(norm(on.result)).not.toBe(norm(off.result));
    _resetGridpassState(); T.mode = 'fail';
    const failed = await plan();
    expect(failed.sc.gridpass_context).toBeUndefined();
    expect(norm(failed.result)).toBe(norm(off.result));
    setFlag(undefined);
  }, 180_000);
});
