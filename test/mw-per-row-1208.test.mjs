// Owner 2026-12-08 "add MW per row" (Grok Coloprice h2h 2026-12-08 item 4): a search_facilities row carries its published
// building MW (power_mw) at every tier, and the MW floor/ceiling filters apply to every caller. get_facility's record and
// the facility-tier filter stay gated.
// No static import of server.mjs: the harness sets the backend base before importing it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';
import { READ_GATED_FILTERS, stripUnreadableFilters } from '../lib/readable-filters.mjs';
import { withheldFields } from '../lib/withheld-copy.mjs';

describe('the wall names what is really withheld', () => {
  const base = { _entity: 'facility', _gated: true, _preview_only: true, preview_scope: { shown: 2, total: 2, withheld_fields: [] } };
  it('rows that carry power_mw (even null) are not told MW is withheld; the specs are named instead', () => {
    const f = withheldFields({ ...base, data: [{ name: 'A', power_mw: 206 }, { name: 'B', power_mw: null }] });
    expect(f.join(' ')).not.toMatch(/MW/);
    expect(f).toEqual(['facility specs (floor area and street address)']);
  });
  it('control: rows without power_mw still name power capacity (MW)', () => {
    expect(withheldFields({ ...base, data: [{ name: 'A' }] })).toEqual(['power capacity (MW)']);
  });
});

describe('filters', () => {
  it('search_facilities MW floor/ceiling are no longer read-gated; tier still is', () => {
    expect(READ_GATED_FILTERS.search_facilities).toEqual(['tier']);
    const r = stripUnreadableFilters('search_facilities', { city: 'Ashburn', min_capacity_mw: 0.5, max_capacity_mw: 500, tier: 3 }, false);
    expect(r.params.min_capacity_mw).toBe(0.5);
    expect(r.params.max_capacity_mw).toBe(500);
    expect(r.params.tier).toBeUndefined();
    expect(r.ignored).toEqual(['tier']);
  });
});

const seen = [];
const row = (name, mw) => ({ name, provider: 'Op', slug: name.toLowerCase().replace(/\W+/g, '-'), city: 'Ashburn', state: 'VA',
  power_mw: mw, address: '1 Secret Road', jv_partners: 'Secret JV', as_of: '2026-11-30' });

describe('end to end, keyless', () => {
  let H; let fence;
  const answer = async (intent) => (await H.call('/mcp', 'execute_plan', { intent }, { 'user-agent': 'test-client' })).msg.result.structuredContent;
  beforeAll(async () => {
    fence = fenceNetwork();
    H = await startHarness({ env: { DCHUB_DCPI_HOLD_KEYLESS: '1' }, extraRoutes: (p, _rq, _b, u) => {
      if (p === '/api/v1/facilities') {
        seen.push(Object.fromEntries(u.searchParams.entries()));
        return { data: [row('Alpha DC1', 206), row('Beta DC2', 0.2), row('Gamma DC3', null), row('Delta DC4', 40), row('Eps DC5', 12), row('Zeta DC6', 9)] };
      }
      if (/^\/api\/v1\/facilities\/[a-z0-9-]+$/.test(p)) return { data: { name: 'Alpha DC1', city: 'Ashburn', state: 'VA', power_mw: 206, address: '1 Secret Road' } };
      return undefined;
    } });
  }, 240_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });

  it('direct search_facilities: rows carry power_mw; other paid fields stay out', async () => {
    const r = await H.call('/mcp', 'search_facilities', { city: 'Ashburn', state: 'VA' }, { 'user-agent': 'test-client' });
    const sc = r.msg.result.structuredContent;
    const rows = sc.data || sc.facilities || [];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].power_mw).toBe(206);
    expect(r.raw).not.toContain('Secret Road');
    expect(r.raw).not.toContain('Secret JV');
  }, 120_000);

  it('the MW floor reaches the backend keyless (not dropped)', async () => {
    seen.length = 0;
    await H.call('/mcp', 'search_facilities', { city: 'Ashburn', state: 'VA', min_capacity_mw: 0.5 }, { 'user-agent': 'test-client' });
    expect(seen.some((q) => Number(q.min_capacity_mw) === 0.5)).toBe(true);
  }, 120_000);

  it('get_facility keyless still carries no MW', async () => {
    const r = await H.call('/mcp', 'get_facility', { slug: 'alpha-dc1' }, { 'user-agent': 'test-client' });
    expect(r.raw).not.toMatch(/"power_mw":\s*206/);
  }, 120_000);

  it('a sized colocation ask says per-row fit from published MW, with no "not applied" line', async () => {
    const o = await answer('Find colocation facilities in Ashburn VA with at least 500 kW available');
    const h = o.intent_answer.headline;
    expect(h).toMatch(/Alpha DC1[^;]*206 MW/);
    expect(h).not.toContain('size filter was not applied');
    expect(h).not.toContain('no row here publishes MW');
  }, 120_000);
});
