// kaf-snapshot.mjs — the keyless answers of the five answer-first tools, normalized, for the flag-off byte-identity
// test (test/keyless-answer-first.test.mjs). The same function captured test/fixtures/kaf-flag-off-baseline.json from
// origin/main (node test/helpers/kaf-snapshot.mjs <origin/main checkout> test/fixtures/kaf-flag-off-baseline.json), so the branch with the flag off
// is compared against main's own output. Normalization only replaces values that differ run to run on ANY build
// (minted relay tokens, short-link codes, session ids, clock dates and times); every other byte is compared.
export const KAF_BASE = 'https://backend.kaf-snapshot.test';
export const GI = { iso: 'PJM', demand_mw: 93825, demand_period: '2026-11-14T14', peak_mw: 102346, min_mw: 85900, load_factor: 0.839,
  queue_depth_gw: 373.6, queue_depth_basis: 'generation_queue', market_count: 64, build_count: 0, build_rate_pct: 0,
  generation_mix: { NG: { mw: 40289 }, NUC: { mw: 30748 } }, as_of: '2026-11-14T14:00:00Z',
  demand_24h: Array.from({ length: 8 }, (_, i) => ({ period: `2026-11-14T${String(i + 1).padStart(2, '0')}`, mw: 90000 + i * 400 })) };
export const QUEUE = { iso: 'ERCOT', total_projects: 1766, project_count: 1766, queued_generation_gw: 461.4,
  queued_generation_gw_as_of: '2026-10-31', as_of: '2026-10-31', by_fuel: { solar: 120.1 },
  projects: Array.from({ length: 6 }, (_, i) => ({ name: `Q${i}`, mw: 100 + i, fuel: 'solar', status: 'active', state: 'TX' })) };
export const ENERGY = { success: true, avg_rate_kwh: 0.0771, scope: 'iso_footprint_avg', filter: { iso: 'ERCOT', sector: 'all', state: null },
  retail_rates: { avg_cents_kwh: 7.71, latest_period: '2026-09', max_cents_kwh: 9.1, min_cents_kwh: 6.2, states_covered: 1 },
  provenance: { as_of: '2026-09-30', as_of_basis: 'last EIA month in the averaged period', source_url: 'https://www.eia.gov/electricity/data/browser/' } };
export const RANK = { criteria: 'ai_ready', rows: Array.from({ length: 12 }, (_, i) => ({ rank: i + 1, market: 'Market ' + i, slug: 'market-' + i,
  score: 90 - i, verdict: 'BUILD', total_mw: 100 + i })) };
// The published facts (dchub-backend /api/v1/answer-first/facts shape).
export const FACTS = { ok: true, schema: 1,
  time_to_power: { rows: [['SPP', 24], ['NYISO', 31], ['ERCOT', 33], ['MISO', 34], ['ISO-NE', 34], ['CAISO', 40], ['PJM', 50]]
    .map(([iso, months]) => ({ iso, months, as_of: '2026-11-28', source: 'https://dchub.cloud/ai-answers/time-to-power-' + iso.toLowerCase() })) },
  generation_queue: { PJM: { gw: 373, as_of: '2026-11-28' }, ERCOT: { gw: 461, as_of: '2026-10-31' }, SPP: { gw: 120, as_of: '2026-11-01' } },
  dcpi_verdicts: { as_of: '2026-11-28T06:00:00Z', total: 267, verdict_counts: { BUILD: 17, CAUTION: 40, AVOID: 210 },
    by_iso: { PJM: { markets: 63, BUILD: 0, CAUTION: 1, AVOID: 62 }, SPP: { markets: 20, BUILD: 11, CAUTION: 5, AVOID: 4 },
      ERCOT: { markets: 30, BUILD: 2, CAUTION: 10, AVOID: 18 } } },
  ercot_large_load: { gw: 474, dc_share_pct: 90, data_label: 'June 2026 data', as_of: '2026-07-29' },
  state_prices: { state: 'TX', state_name: 'Texas', industrial: 6.99, commercial: 8.96, month: 'September 2026', period: '2026-09', as_of: '2026-09-30' },
  henry_hub: { usd_mmbtu: 3.12, as_of: '2026-11-26' },
  top_composite: { as_of: '2026-11-28', rows: Array.from({ length: 12 }, (_, i) => ({ market: 'M' + i, slug: 'm' + i, iso: 'SPP',
    verdict: 'BUILD', composite: 80 - i, as_of: '2026-11-28' })) } };
export const CASES = Object.freeze([
  ['get_grid_intelligence', { iso: 'PJM' }],
  ['get_interconnection_queue', { iso: 'ERCOT' }],
  ['get_energy_prices', { iso: 'ERCOT', state: 'TX' }],
  ['rank_markets', { criteria: 'ai_ready' }],
  ['execute_plan', { intent: 'which ISO has the shortest time-to-power right now' }],
]);

export function installFetch(log = { urls: [], track: [] }, facts = FACTS) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input && input.url ? input.url : input);
    const j = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    let u; try { u = new URL(url); } catch { return j({ error: 'fenced' }, 503); }
    if (u.origin !== new URL(KAF_BASE).origin) return j({ error: 'fenced' }, 503);   // loopback plan steps, anything off-base
    const p = u.pathname;
    log.urls.push(p + u.search);
    let body = {}; try { body = JSON.parse((init && init.body) || '{}'); } catch { body = {}; }
    if (p === '/api/v1/mcp/track') { log.track.push(body); return j({ ok: true }); }
    if (p === '/api/v1/answer-first/facts') return facts ? j(structuredClone(facts)) : j({ error: 'not_found' }, 404);
    if (p.startsWith('/api/v1/grid/intelligence/')) return j(structuredClone(GI));
    if (p.startsWith('/api/v1/interconnection-queue')) return j(structuredClone(QUEUE));
    if (p.startsWith('/api/v1/energy/')) return j(structuredClone(ENERGY));
    if (p === '/api/v1/mcp/tools/rank_markets') return j(structuredClone(RANK));
    if (p === '/api/v1/mcp/should-mint-claim') return j({ should_mint: false });
    if (p.startsWith('/api/v1/mcp/credits/balance')) return j({ credits: 0, had_pack: false });
    if (p === '/api/v1/mcp/full-cap/consume' || p === '/api/v1/mcp/full-cap/peek') return j({ ok: false });
    return j({});
  };
  return () => { globalThis.fetch = real; };
}

export function normalize(v) {
  return JSON.stringify(v)
    .replace(/\/upgrade\/h\/[A-Za-z0-9_\-.]+/g, '/upgrade/h/<tok>')
    .replace(/\/u\/[A-Za-z0-9_\-]+/g, '/u/<code>')
    .replace(/\/go\/c\/[A-Za-z0-9_\-.]+/g, '/go/c/<tok>')
    .replace(/sess-kaf-[a-z0-9-]+/g, '<sid>')
    .replace(/"(plan_id|replay_id|run_id|request_id|trace_id|minted)":"[^"]*"/g, '"$1":"<id>"')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<uuid>')
    .replace(/\b[0-9a-f]{32,64}\b/g, '<hex>')
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '<ts>')
    .replace(/\b\d{2}:\d{2}( UTC)?\b/g, '<hm>')
    .replace(/(\\?"(?:duration_ms|elapsed_ms|ms|took_ms|latency_ms|step_ms|wall_ms)\\?":)\d+/g, '$10')
    .replace(/\d{4}-\d{2}-\d{2}/g, (d) => (d.startsWith('2026-11-14') || d.startsWith('2026-10-31') || d.startsWith('2026-09-30') ? d : '<date>'));
}

// seat(i, over): a keyless /mcp call as the HTTP handler builds it.
export function seat(i, over = {}) {
  return { tier: 'free', platform: 'cursor', client_name_raw: 'cursor', user_agent: 'cursor/1.0', client_ip: '198.18.90.' + i,
    session_id: 'sess-kaf-' + i, ...over };
}
export async function callTool(S, TOOLS, name, args, s) {
  const T = TOOLS[name];
  const parsed = await T.inputSchema.safeParseAsync(args);
  if (!parsed.success) throw new Error('zod rejected ' + name);
  return S._ctxALS.run(s, () => T.handler(parsed.data, { signal: new AbortController().signal }));
}
export async function snapshot(S, TOOLS, { seatOver = {}, offset = 0 } = {}) {
  const out = {};
  let i = offset;
  for (const [name, args] of CASES) {
    i += 1;
    const r = await callTool(S, TOOLS, name, args, seat(i, seatOver));
    out[name] = JSON.parse(normalize(r));
  }
  return out;
}
export function descriptions(S) {
  const srv = S.createServer();
  const out = {};
  for (const n of ['get_grid_intelligence', 'get_interconnection_queue', 'get_energy_prices', 'rank_markets', 'execute_plan']) {
    out[n] = srv._registeredTools[n].description;
  }
  return out;
}

// CLI: node test/helpers/kaf-snapshot.mjs <dir containing server.mjs> <out.json>  -> the baseline JSON (server logs go to stdout).
if (import.meta.url === `file://${process.argv[1]}`) {
  process.env.DCHUB_INTERNAL_KEY = 'kaf-snapshot-key-not-real';
  process.env.DCHUB_API_BASE = KAF_BASE;
  process.env.DCHUB_QUOTA_HINT = '1';
  installFetch();
  const S = await import(process.argv[2] + '/server.mjs');
  const TOOLS = S.createServer()._registeredTools;
  const snap = await snapshot(S, TOOLS);
  const qa = await snapshot(S, TOOLS, { seatOver: { user_agent: 'cursor/1.0 dchub-qa-readonly' }, offset: 20 });
  (await import('node:fs')).writeFileSync(process.argv[3], JSON.stringify({ descriptions: descriptions(S), keyless: snap, qa }, null, 1) + '\n');
  process.exit(0);
}
