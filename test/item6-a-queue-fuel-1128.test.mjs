// item6-a-queue-fuel-1128.test.mjs — Grok stay-ahead 2026-11-28, item 6a: "MISO interconnection queue by fuel, solar
// versus gas" leads with the queue's MW by fuel (unlabelled kept as a bucket), through the real /mcp execute_plan
// handler against a stub backend. Bucket counts are MISO's live active rows (refined read, 2026-11-28, 500-row sample).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';
import { readFileSync } from 'node:fs';
import { buildQueueFuelAnswer, orderBuckets } from '../lib/queue-fuel-answer.mjs';
import { buildGenerationMixAnswer, fleetLines } from '../lib/plan-entities.mjs';

const FX = JSON.parse(readFileSync(new URL('./fixtures/item6-ikl-live-1128.json', import.meta.url), 'utf8'));
const body = (tool) => (FX.l_keyed.find((e) => e.tool === tool) || {}).result || {};
const MISO_FUEL = [{ fuel: 'Solar', requests: 236, mw: 44913.4 }, { fuel: 'unlabelled', requests: 360, mw: 98000.0 },
  { fuel: 'Battery Storage', requests: 188, mw: 34558.6 }, { fuel: 'Gas', requests: 40, mw: 24406.9 },
  { fuel: 'Wind', requests: 110, mw: 22169.9 }, { fuel: 'Hybrid', requests: 16, mw: 24255.0 }, { fuel: 'Nuclear', requests: 4, mw: 1832.6 }];
const SECRET = 'item6-a-e2e-internal-key-not-real';
const K_PRO = 'dch_item6a_pro_test_key_not_real';
const refinedSeen = [];
const fleetSeen = [];
const VA_FLEET = [{ fuel: 'Natural gas', mw: 15095.2, generators: 120 }, { fuel: 'Solar', mw: 5308.0, generators: 300 },
  { fuel: 'Nuclear', mw: 3654.0, generators: 4 }, { fuel: 'Hydro', mw: 3500.0, generators: 40 }, { fuel: 'Coal', mw: 1600.0, generators: 8 },
  { fuel: 'Oil', mw: 1200.0, generators: 60 }, { fuel: 'Biomass', mw: 900.0, generators: 20 }, { fuel: 'Wind', mw: 342.8, generators: 2 }];
let stub, httpServer, PORT, _planQuery, _queueByFuelFromRequest;
const freePort = () => new Promise((resolve) => {
  const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      const u = new URL(req.url, 'http://stub');
      const p = u.pathname;
      const send = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (p === '/api/v1/keys/validate') {
        let raw = ''; req.on('data', (c) => { raw += c; });
        return req.on('end', () => { let k = ''; try { k = JSON.parse(raw || '{}').api_key || ''; } catch (_e) { /* none */ }
          send(k === K_PRO ? { valid: true, tier: 'pro', developer_id: 'dev_item6a' } : { valid: false, tier: 'free' }); });
      }
      if (p === '/api/v1/interconnection-queue/refined') {
        refinedSeen.push(u.search);
        return send({ ok: true, _entity: 'queue_results', count_returned: 1, count_total_matching: 994, total_queued_mw: 250136.4,
          filters_applied: { iso: 'MISO', status: 'active' }, freshness_by_iso: { MISO: { source_as_of: '2026-11-28T06:04:48Z' } },
          results: [{ project_name: 'P', iso: 'MISO', fuel_type: 'Gas', capacity_mw: 2220, queue_status: 'active' }],
          mw_by_fuel: MISO_FUEL, summary: { by_iso: { MISO: 1 }, by_fuel_class: { 'firm/baseload-capable': 1 } } });
      }
      if (p === '/api/v1/generator-inventory') {
        fleetSeen.push(u.search);
        return send({ ok: true, summary: true, state: 'VA', period: '2026-09', total_mw: 31600.0,
          fuel_mix_mw: VA_FLEET, top_plants: [{ plant_name: 'Bath County', mw: 2862.0, fuels: ['Hydro'] },
            { plant_name: 'North Anna', mw: 1960.0, fuels: ['Nuclear'] }, { plant_name: 'Greensville', mw: 1773.0, fuels: ['Natural gas'] }],
          basis: 'Operating generators (EIA-860M status OP), nameplate MW.', source: 'EIA-860M' });
      }
      if (p === '/api/v1/energy/renewable') return send({ success: true, state: 'VA', projects: [] });
      if (p === '/api/v1/interconnection-queue/by-iso') return send({ iso: 'MISO', queued_generation_gw: 250.3, project_count: 1136 });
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
  _planQuery = S._planQuery;
  _queueByFuelFromRequest = S._queueByFuelFromRequest;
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
async function plan(args, extra = {}) {
  const h0 = { 'x-forwarded-for': `198.18.93.${ipN++}`, ...extra };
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

const Q = 'MISO interconnection queue by fuel, solar versus gas';

describe('6a: the plan', () => {
  it('runs the two queue reads over every matching row, and no unresolved site, gas-price or renewables step', () => {
    const p = _planQuery(Q, {});
    expect(p.intent_class).toBe('interconnection_queue');
    expect(p.recommended_sequence.map((s) => s.tool)).toEqual(['get_interconnection_queue', 'get_refined_queue']);
    expect(p.recommended_sequence[1].args_hint).toEqual({ iso: 'MISO' });
  });
  it('a queue ask with no fuel split keeps its geocoded survivors and site read', () => {
    const p = _planQuery('MISO interconnection queue for 100 MW', {});
    const rq = p.recommended_sequence.find((s) => s.tool === 'get_refined_queue');
    expect(rq.args_hint.geocoded_only).toBe(true);
    expect(p.recommended_sequence.map((s) => s.tool)).toContain('analyze_site');
  });
});

// Review of mcp#1851 (2026-11-28): "<fuel> and <fuel>" in a headroom, time-to-power or site ask names a site, not a
// queue split. These plan exactly as on origin/main (read from main's _planQuery, 2026-11-28).
const PH = '<2-letter US state, e.g. VA>';
const SAME_AS_MAIN = [
  ['Evaluate 100 MW power headroom in PJM for a gas and solar campus', 'grid_headroom', [['get_grid_intelligence', { iso: 'PJM' }],
    ['get_interconnection_queue', { iso: 'PJM' }], ['get_refined_queue', { iso: 'PJM', min_mw: 100 }], ['get_gas_index', { state: PH }],
    ['get_renewable_energy', { state: PH }]]],
  ['How soon can a 200 MW solar and storage project get power in ERCOT?', 'grid_headroom', [['get_grid_intelligence', { iso: 'ERCOT' }],
    ['get_interconnection_queue', { iso: 'ERCOT' }], ['get_refined_queue', { iso: 'ERCOT', min_mw: 200 }], ['get_renewable_energy', { state: PH }]]],
  ['Find ERCOT interconnection queue projects over 100 MW for a solar and storage site', 'interconnection_queue', [
    ['get_interconnection_queue', { iso: 'ERCOT' }], ['get_refined_queue', { iso: 'ERCOT', min_mw: 100, geocoded_only: true }],
    ['analyze_site', { candidate_id: '<cand_… from a step-2 survivor>', capacity_mw: 100 }], ['get_renewable_energy', { state: PH }]]],
];
describe('6a: a bare "<fuel> and <fuel>" is not a fuel split', () => {
  for (const [q, cls, steps] of SAME_AS_MAIN) {
    it(`plans as main: ${q}`, () => {
      const p = _planQuery(q, {});
      expect(p.intent_class).toBe(cls);
      expect(p.recommended_sequence.map((s) => [s.tool, s.args_hint])).toEqual(steps);
    });
  }
  it('a fuel split asked without the queue is not a queue-by-fuel ask', () => {
    const p = _planQuery('PJM power headroom for 100 MW, solar versus gas', {});
    expect(p.recommended_sequence.map((s) => s.tool)).toContain('get_gas_index');
  });
  it('a headroom plan never answers with the queue split, even with mw_by_fuel in hand', () => {
    const ex = [{ step: 3, tool: 'get_refined_queue', status: 'executed', args: { iso: 'PJM' },
      result: { count_total_matching: 994, filters_applied: { iso: 'PJM' }, mw_by_fuel: MISO_FUEL } }];
    expect(buildQueueFuelAnswer({ intent: SAME_AS_MAIN[0][0], intent_class: 'grid_headroom', fuel_ask: true }, ex, null)).toBeNull();
  });
  it('the by-fuel header counts only from loopback, and is removed from the request', () => {
    const req = (ra, v) => ({ socket: { remoteAddress: ra }, headers: { 'x-dchub-plan-queue-by-fuel': v } });
    const r1 = req('127.0.0.1', '1');
    expect(_queueByFuelFromRequest(r1)).toBe(true);
    expect(r1.headers['x-dchub-plan-queue-by-fuel']).toBeUndefined();
    expect(_queueByFuelFromRequest(req('::ffff:127.0.0.1', '1'))).toBe(true);
    expect(_queueByFuelFromRequest(req('203.0.113.9', '1'))).toBe(false);
    expect(_queueByFuelFromRequest(req('127.0.0.1', 'true'))).toBe(false);
  });
});

describe('6a: the answer', () => {
  const ex = (rows, extra = {}) => [{ step: 2, tool: 'get_refined_queue', status: 'executed', args: { iso: 'MISO' },
    result: { count_total_matching: 994, total_queued_mw: 250136.4, filters_applied: { iso: 'MISO' },
      freshness_by_iso: { MISO: { source_as_of: '2026-11-28T06:04:48Z' } }, mw_by_fuel: rows, ...extra } }];
  it('names the asked fuels first, the rest by MW, unlabelled last, and the total they sum to', () => {
    const a = buildQueueFuelAnswer({ intent: Q, intent_class: 'interconnection_queue', fuel_ask: true }, ex(MISO_FUEL), null);
    expect(a.headline).toBe('MISO active interconnection queue by fuel (MISO queue file, as of 2026-11-28): Solar 44.9 GW (236 requests), '
      + 'Gas 24.4 GW (40 requests), Battery Storage 34.6 GW (188 requests), Hybrid 24.3 GW (16 requests), Wind 22.2 GW (110 requests), '
      + 'Nuclear 1.8 GW (4 requests), unlabelled 98.0 GW (360 requests); 250.1 GW across 994 requests in all. Requested generation, not built capacity.');
    expect(a.not_established.join(' ')).toMatch(/"unlabelled" is 360 requests the MISO file gives no fuel for/);
    expect(a.facts.find((f) => f.fuel === 'unlabelled').mw).toBe(98000);
  });
  it('withheld MW: request counts only, and says the MW is withheld; no GW figure', () => {
    const rows = MISO_FUEL.map((b) => ({ ...b, mw: null }));
    const a = buildQueueFuelAnswer({ intent: Q, intent_class: 'interconnection_queue', fuel_ask: true }, ex(rows, { total_queued_mw: null }), null);
    expect(a.headline).toMatch(/^MISO active interconnection queue by fuel, in requests \(MISO queue file, as of 2026-11-28\): Solar 236, Gas 40,/);
    expect(a.headline).toMatch(/unlabelled 360; 994 requests in all\. The MW per fuel is withheld at this access level\.$/);
    expect(a.headline).not.toMatch(/GW/);
  });
  it('no fuel ask, no mw_by_fuel, or another class: no answer', () => {
    expect(buildQueueFuelAnswer({ intent: Q, intent_class: 'interconnection_queue', fuel_ask: false }, ex(MISO_FUEL), null)).toBeNull();
    expect(buildQueueFuelAnswer({ intent: Q, intent_class: 'interconnection_queue', fuel_ask: true }, ex(undefined), null)).toBeNull();
    expect(buildQueueFuelAnswer({ intent: Q, intent_class: 'colocation', fuel_ask: true }, ex(MISO_FUEL), null)).toBeNull();
  });
  it('order follows the question: "gas versus solar" puts Gas first', () => {
    expect(orderBuckets(MISO_FUEL, 'gas versus solar').slice(0, 2).map((b) => b.fuel)).toEqual(['Gas', 'Solar']);
  });
});

describe('6a: through execute_plan', () => {
  it('keyed: the refined read asks the backend for mw_by_fuel, and the lead is the fuel split', async () => {
    const { sc, lead } = await plan({ intent: Q }, { 'x-api-key': K_PRO });
    expect(refinedSeen.some((q) => /[?&]by_fuel=1\b/.test(q))).toBe(true);
    expect(sc.intent_answer && sc.intent_answer.kind).toBe('queue_by_fuel');
    expect(lead).toMatch(/MISO active interconnection queue by fuel \(MISO queue file, as of 2026-11-28\): Solar 44\.9 GW \(236 requests\), Gas 24\.4 GW/);
    expect(sc.executed.filter((e) => e.status === 'skipped_unresolved')).toEqual([]);
  }, 120_000);
  it('a refined read outside a queue-by-fuel plan sends no by_fuel (no extra GROUP BY)', async () => {
    const n0 = refinedSeen.length;
    const { sc } = await plan({ intent: SAME_AS_MAIN[0][0] }, { 'x-api-key': K_PRO });
    const mine = refinedSeen.slice(n0);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.some((q) => /by_fuel/.test(q))).toBe(false);
    expect(sc.intent_answer && sc.intent_answer.kind).not.toBe('queue_by_fuel');
  }, 120_000);
  it('a headroom plan that names the queue and a fuel split still sends no by_fuel (the split is a queue-class answer)', async () => {
    const q = 'Evaluate 100 MW power headroom in PJM and its interconnection queue, solar versus gas';
    expect(_planQuery(q, {}).intent_class).toBe('grid_headroom');
    const n0 = refinedSeen.length;
    await plan({ intent: q }, { 'x-api-key': K_PRO });
    const mine = refinedSeen.slice(n0);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.some((x) => /by_fuel/.test(x))).toBe(false);
  }, 120_000);
  it('keyless: the tier preview carries no per-fuel MW, and no unresolved steps', async () => {
    const { sc, lead } = await plan({ intent: Q });
    expect(lead).not.toMatch(/\d GW \(\d+ requests?\)/);
    expect(lead).toMatch(/MISO active interconnection queue by fuel, in requests .*Solar 236, Gas 40,.*The MW per fuel is withheld at this access level\./);
    expect(JSON.stringify(sc)).not.toMatch(/44913|24406\.9/);
    expect(sc.executed.filter((e) => e.status === 'skipped_unresolved')).toEqual([]);
  }, 120_000);
});

const QC = 'Generation capacity mix in Virginia for data center power planning';
const fleetEx = (fleet) => [{ step: 3, tool: 'get_renewable_energy', status: 'executed', args: { state: 'VA' },
  result: { success: true, operating_fleet: fleet } }];
const FLEET = { state: 'VA', period: '2026-09', total_mw: 31600.0, fuel_mix_mw: VA_FLEET,
  top_plants: [{ plant_name: 'Bath County', mw: 2862.0, fuels: ['Hydro'] }, { plant_name: 'North Anna', mw: 1960.0, fuels: ['Nuclear'] },
    { plant_name: 'Greensville', mw: 1773.0, fuels: ['Natural gas'] }, { plant_name: 'Surry', mw: 1695.0, fuels: ['Nuclear'] }] };

describe('6c: the plan', () => {
  it('a capacity mix for a state reads that state\'s operating fleet', () => {
    const p = _planQuery(QC, {});
    expect(p.intent_class).toBe('generation_mix');
    expect(p.recommended_sequence.find((s) => s.tool === 'get_renewable_energy').args_hint).toEqual({ state: 'VA' });
  });
  it('a mix asked as the hour\'s generation does not', () => {
    const p = _planQuery('What is the generation mix in Virginia right now', {});
    expect(p.recommended_sequence.map((s) => s.tool)).not.toContain('get_renewable_energy');
  });
});

describe('6c: the answer', () => {
  it('leads with installed MW by fuel, shares, the largest three plants and the EIA-860M month', () => {
    const a = buildGenerationMixAnswer({ intent: QC, intent_class: 'generation_mix', grids: [{ grid: 'PJM', state: 'VA' }] }, fleetEx(FLEET), null);
    expect(a.headline).toBe('VA installed generating capacity: 31,600 MW operating — natural gas 15,095 MW (47.8%), solar 5,308 MW (16.8%), '
      + 'nuclear 3,654 MW (11.6%), hydro 3,500 MW (11.1%), coal 1,600 MW (5.1%), oil 1,200 MW (3.8%), other fuels 1,243 MW (3.9%) '
      + '(EIA-860M operating generators, 2026-09 report). Largest plants: Bath County 2,862 MW (hydro); North Anna 1,960 MW (nuclear); '
      + 'Greensville 1,773 MW (natural gas).');
    expect(a.as_of).toBe('2026-09');
    expect(a.evidence.join(' ')).not.toMatch(/not in this read/);
    expect(a.facts.find((f) => f.fuel === 'Solar').mw).toBe(5308);
  });
  const pjm = { step: 1, tool: 'compare_isos', status: 'executed', args: { isos: 'PJM' },
    result: { comparison: { PJM: { generation_mix_pct: { NG: 44, NUC: 31, COL: 15 }, generation_mix_period: '2026-11-28T18' } } } };
  const ctx = { intent: QC, intent_class: 'generation_mix', grids: [{ grid: 'PJM', state: 'VA' }] };
  it('with the hourly mix beside it: installed MW first, the hourly mix after, and no "not in this read"', () => {
    const a = buildGenerationMixAnswer(ctx, [pjm, ...fleetEx(FLEET)], null);
    expect(a.headline.indexOf('VA installed generating capacity')).toBe(0);
    expect(a.headline.indexOf('PJM generation mix')).toBeGreaterThan(0);
    expect(a.evidence.join(' ')).toMatch(/not installed capacity\.$/);
    expect(a.evidence.join(' ')).not.toMatch(/not in this read/);
  });
  it('the hourly mix alone, asked as capacity, still says installed capacity by fuel is not in this read', () => {
    const a = buildGenerationMixAnswer(ctx, [pjm], null);
    expect(a.headline).toMatch(/^PJM generation mix/);
    expect(a.evidence.join(' ')).toMatch(/installed capacity by fuel is not in this read/);
  });
  it('no fleet: no line, and a capacity ask with only the hourly mix still says installed capacity is not in this read', () => {
    expect(fleetLines(fleetEx(null), null)).toEqual([]);
    expect(fleetLines(fleetEx({ ...FLEET, fuel_mix_mw: [] }), null)).toEqual([]);
    // A list cut to three rows does not sum to the total: no line rather than a partial sum called the total.
    expect(fleetLines(fleetEx({ ...FLEET, fuel_mix_mw: VA_FLEET.slice(0, 3) }), null)).toEqual([]);
    expect(fleetLines(fleetEx({ ...FLEET, _fuel_mix_mw_total_in_pro: 8 }), null)).toEqual([]);
  });
});

describe('6c: through execute_plan', () => {
  it('get_renewable_energy carries the operating fleet and the lead is installed MW by fuel', async () => {
    const { sc, lead } = await plan({ intent: QC }, { 'x-api-key': K_PRO });
    expect(fleetSeen.some((q) => /state=VA/.test(q) && /summary=1/.test(q))).toBe(true);
    expect(sc.intent_answer && sc.intent_answer.kind).toBe('generation_mix');
    expect(lead).toMatch(/VA installed generating capacity: 31,600 MW operating/);
    expect(lead).toMatch(/Bath County 2,862 MW/);
  }, 120_000);
  it('keyless: the public EIA-860M fleet is served whole (no 3-row cut), so the shares sum to the total', async () => {
    const { lead } = await plan({ intent: QC });
    expect(lead).toMatch(/VA installed generating capacity: 31,600 MW operating — natural gas 15,095 MW \(47\.8%\), solar/);
    expect(lead).toMatch(/other fuels 1,243 MW/);
  }, 120_000);
});
