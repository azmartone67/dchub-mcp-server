// rank-iso-index-1129.test.mjs — rank_markets iso= kept 0 of 50 rows live on 2026-11-29 for criteria=most_capacity
// (rows_on_grid: 0 with Dallas #6 nationally, keyless and paid): the facility-registry rankings carry no iso on their
// rows, only the DCPI ranking (ai_ready) does. A row with no iso of its own is now placed by the DCPI market index.
// The rows below mirror the live paid read (city, state, market "dallas-tx", metro_slug "dallas", no iso).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { filterRankRowsByIso } from '../lib/plan-quality-1127.mjs';

const LIVE = [['Ashburn', 'VA', 5793], ['Sterling', 'VA', 2652], ['Phoenix', 'AZ', 1591], ['Quincy', 'WA', 1402], ['Reno', 'NV', 1355],
  ['Dallas', 'TX', 1268], ['Manassas', 'VA', 1202], ['Chicago', 'IL', 1061], ['San Antonio', 'TX', 897], ['Plano', 'TX', 814]]
  .map(([city, state, mw], i) => {
    const slug = city.toLowerCase().replace(/ /g, '-');
    return { rank: i + 1, city, state, total_mw: mw, market: `${slug}-${state.toLowerCase()}`, metro_slug: slug };
  });
const IDX = { as_of: '2026-11-08', markets: [
  { slug: 'ashburn', iso: 'PJM', states: ['VA'] }, { slug: 'sterling', iso: 'PJM', states: ['VA'] }, { slug: 'phoenix', iso: 'WECC', states: ['AZ'] },
  { slug: 'quincy', iso: 'WECC', states: ['WA'] }, { slug: 'reno', iso: 'WECC', states: ['NV'] }, { slug: 'dallas', iso: 'ERCOT', states: ['TX'] },
  { slug: 'manassas', iso: 'PJM', states: ['VA'] }, { slug: 'chicago', iso: 'PJM', states: ['IL'] }, { slug: 'san-antonio', iso: 'ERCOT', states: ['TX'] },
  { slug: 'plano', iso: 'ERCOT', states: ['TX'] }, { slug: 'abilene', iso: 'ERCOT', states: ['TX'] }] };

describe('filterRankRowsByIso places rows with no iso by the DCPI market index', () => {
  it('most_capacity rows: ERCOT keeps Dallas, San Antonio, Plano in rank order (was 0 rows)', () => {
    const out = filterRankRowsByIso({ results: LIVE.map((r) => ({ ...r })) }, 'ERCOT', 5, IDX);
    expect(out.results.map((r) => r.city)).toEqual(['Dallas', 'San Antonio', 'Plano']);
    expect(out.iso_filter).toMatchObject({ iso: 'ERCOT', rows_read: 10, rows_on_grid: 3, rows_returned: 3, rows_placed_by_index: 10 });
    expect(out.iso_filter.note).toMatch(/10 rows carried no grid of their own and were placed by the DCPI market index\./);
    expect(out.iso_filter.rows_unplaced).toBeUndefined();
  });
  it('a row\'s own iso wins over the index', () => {
    const rows = [{ rank: 1, metro_slug: 'dallas', state: 'TX', iso: 'SPP' }, { rank: 2, metro_slug: 'plano', state: 'TX' }];
    const out = filterRankRowsByIso({ results: rows }, 'ERCOT', 5, IDX);
    expect(out.results.map((r) => r.metro_slug)).toEqual(['plano']);
    expect(out.iso_filter.rows_placed_by_index).toBe(1);
  });
  it('the market slug with its state suffix dropped places a row with no metro_slug', () => {
    const out = filterRankRowsByIso({ results: [{ rank: 1, market: 'abilene-tx', state: 'TX' }] }, 'ERCOT', 5, IDX);
    expect(out.results).toHaveLength(1);
  });
  it('the index entry\'s states guard a same-name slug in another state', () => {
    const out = filterRankRowsByIso({ results: [{ rank: 1, metro_slug: 'dallas', state: 'GA' }] }, 'ERCOT', 5, IDX);
    expect(out.results).toEqual([]);
    expect(out.iso_filter.rows_unplaced).toBe(1);
  });
  it('no index given: rows with no iso are left out, and the note does not claim an index lookup', () => {
    const f = filterRankRowsByIso({ results: [{ rank: 1, metro_slug: 'dallas', state: 'TX' }] }, 'ERCOT', 5).iso_filter;
    expect(f).toMatchObject({ rows_on_grid: 0, rows_unplaced: 1 });
    expect(f.note).toMatch(/no market index was available/);
  });
  it('a row the index does not place is left out and counted', () => {
    const out = filterRankRowsByIso({ results: [{ rank: 1, metro_slug: 'nowhere', state: 'TX' }, { rank: 2, metro_slug: 'dallas', state: 'TX' }] }, 'ERCOT', 5, IDX);
    expect(out.results.map((r) => r.metro_slug)).toEqual(['dallas']);
    expect(out.iso_filter).toMatchObject({ rows_placed_by_index: 1, rows_unplaced: 1 });
    expect(out.iso_filter.note).toMatch(/1 row carried no grid and is not in the DCPI market index, so it was left out\./);
  });
});

// The handler passes the server's own index (lib/dcpi-markets.data.mjs, with states), so a live-shaped most_capacity
// page held to ERCOT returns the Texas rows.
const BASE = 'https://rank-iso-index-1129.test';
let S, TOOLS, realFetch, prevInternal;
beforeAll(async () => {
  prevInternal = process.env.DCHUB_INTERNAL_KEY;
  process.env.DCHUB_INTERNAL_KEY = 'rank-iso-1129-internal-key';
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = new URL(String(input && input.url ? input.url : input));
    const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    // + Columbus, GA: the server index has columbus for OH (PJM) only, so the states guard keeps it off PJM.
    if (u.pathname === '/api/v1/mcp/tools/rank_markets') return json({ criteria: 'most_capacity', served_on: '2026-11-29',
      results: [...LIVE.map((r) => ({ ...r })), { rank: 11, city: 'Columbus', state: 'GA', total_mw: 120, market: 'columbus-ga', metro_slug: 'columbus' }] });
    return json({});
  };
  const prev = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = BASE;
  S = await import('../server.mjs');
  if (prev === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prev;
  TOOLS = S.createServer()._registeredTools;
}, 60_000);
afterAll(() => {
  globalThis.fetch = realFetch;
  if (prevInternal === undefined) delete process.env.DCHUB_INTERNAL_KEY; else process.env.DCHUB_INTERNAL_KEY = prevInternal;
});

let n = 0;
async function rank(args) {
  const T = TOOLS.rank_markets;
  const parsed = await T.inputSchema.safeParseAsync(args);
  expect(parsed.success).toBe(true);
  const seat = { tier: 'free', platform: 'claude', client_name_raw: 'claude-code', client_ip: `203.0.117.${70 + (++n)}`, session_id: `sess-rank-iso-1129-${n}` };
  const r = await S._ctxALS.run(seat, () => T.handler(parsed.data, { signal: new AbortController().signal }));
  return (r.content || []).map((c) => c.text).join('\n');
}
describe('rank_markets handler: most_capacity held to a grid', () => {
  it('ERCOT returns the Texas rows the registry ranked, not an empty page', async () => {
    const t = await rank({ criteria: 'most_capacity', region: 'us', iso: 'ERCOT', limit: 5 });
    expect(t).toMatch(/"rows_on_grid":3/);
    expect(t).toMatch(/Dallas/);
    expect(t).not.toMatch(/Ashburn|Phoenix|Chicago/);
  });
  it('PJM keeps the Virginia and Chicago rows and not Columbus, GA (the index has columbus for OH only)', async () => {
    const t = await rank({ criteria: 'most_capacity', region: 'us', iso: 'PJM', limit: 10 });
    expect(t).toMatch(/Ashburn/);
    expect(t).toMatch(/"rows_on_grid":4/);
    expect(t).not.toMatch(/Columbus/);
  });
});
