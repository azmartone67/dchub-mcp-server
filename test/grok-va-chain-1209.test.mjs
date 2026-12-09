// Grok brain fix block 2026-12-08 (200 MW siting chain, VA/PJM). One file for the MCP-side items.
import { describe, it, expect } from 'vitest';
import { stampOutreach, citeTzNote } from '../lib/agent-outreach.mjs';

describe('item 9: cite day vs UTC as_of', () => {
  it('names both zones when the Phoenix cite day differs from the UTC as_of day', () => {
    const sc = { market_slug: 'ashburn', citation: { cite_as: 'DC Hub, dchub.cloud', as_of: '2026-12-09T00:24:25.735526+00:00' } };
    const out = stampOutreach({ content: [{ type: 'text', text: '{}' }], structuredContent: sc }, 'get_market_dcpi_rank', {}).structuredContent;
    expect(out.cite_as).toMatch(/as of 2026-12-08/);
    expect(out.cite_as_tz).toBe('America/Phoenix');
    expect(out.as_of_tz).toBe('UTC');
    expect(out.date_convention).toMatch(/2026-12-08.*2026-12-09 UTC/);
  });
  it('adds nothing when the days agree', () => {
    expect(citeTzNote({ cite_as: 'DC Hub (dchub.cloud), as of 2026-12-08', as_of: '2026-12-08T15:00:00Z' })).toBeNull();
    expect(citeTzNote({ cite_as: 'DC Hub (dchub.cloud), as of 2026-12-08', as_of: '2026-12-08' })).toBeNull();
  });
});

import { waterGrain } from '../lib/water-grain.mjs';
import { readFileSync } from 'node:fs';
describe('item 7: get_water_risk says its grain', () => {
  const body = { success: true, state: 'VA', current_drought_pct: 79, dominant_severity: 'Moderate (D1)',
    latest_week: { date: '2026-12-01T00:00:00', d0_pct: 78.99 } };
  it('labels the state grain and dates the USDM week', () => {
    const o = waterGrain(body);
    expect(o.grain).toBe('state');
    expect(o.grain_note).toMatch(/VA.*every point/);
    expect(o.as_of).toBe('2026-12-01');
  });
  it('leaves errors alone', () => {
    const e = { success: false, error: 'x' };
    expect(waterGrain(e)).toBe(e);
  });
  it('the registered description no longer promises a point score or a 12-month outlook', () => {
    const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const line = src.split('\n').find((l) => l.includes("trackedTool(srv, 'get_water_risk'"));
    expect(line).not.toMatch(/outlook_12mo|water_stress_score \(0-100/);
    expect(line).toMatch(/grain:\\"state\\"|grain:"state"/);
    expect(src).toMatch(/JSON\.stringify\(waterGrain\(payload\)\)/);
  });
});

import { changesFallbackParams } from '../lib/daily-habit.mjs';
describe('item 12: get_changes window=7d keeps the watchlist on its since= retry', () => {
  it('a backend that ignored window=7d is asked again WITH the watchlist', () => {
    const fb = changesFallbackParams({ window: '7d', watchlist: ['northern-virginia'] }, { ok: true, counts: {} },
      new Date('2026-12-09T00:00:00Z'));
    expect(fb.since).toBe('2026-12-02T00:00:00.000Z');
    expect(fb.watchlist).toBe('northern-virginia');
  });
});

import { planMarketSlugs } from '../lib/plan-market-slug.mjs';
describe('item 1: execute_plan siting asks', () => {
  it('"Evaluate a 200 MW data center site in Virginia (PJM)" routes to the siting plan with a market step', async () => {
    const S = await import('../server.mjs');
    const r = S._planQuery('Evaluate a 200 MW data center site in Virginia (PJM)', { state: 'VA', iso: 'PJM', capacity_mw: 200 });
    expect(r.intent_class).toBe('capacity_search');
    expect(r.recommended_sequence.some((s) => s.tool === 'get_market_dcpi_rank')).toBe(true);
    // a headroom ask with no site stays a headroom ask
    expect(S._planQuery('evaluate 100 MW power headroom for a GPU training cluster in PJM', {}).intent_class).toBe('grid_headroom');
  }, 60000);
  it('top-level market_slug is the slug get_market_dcpi_rank echoed', () => {
    const e = { tool: 'get_market_dcpi_rank', status: 'executed', args: { market_slug: 'northern-virginia' } };
    const full = new Map([[e, { market_slug: 'ashburn', _requested_slug: 'northern-virginia', _canonical_slug: 'ashburn' }]]);
    const o = planMarketSlugs('capacity_search', [{ tool: 'get_refined_queue', status: 'executed', args: {} }, e], full);
    expect(o.market_slug).toBe('ashburn');
    expect(o.market_slugs).toEqual(['ashburn']);
    expect(o.requested_market_slugs).toEqual(['northern-virginia']);
    expect(planMarketSlugs('capacity_search', [{ tool: 'get_market_dcpi_rank', status: 'skipped', args: { market_slug: '<slug>' } }], new Map()))
      .toEqual({});
    expect(planMarketSlugs('price', [e], full)).toEqual({});
  });
});

import { slugEcho, withSlugEcho } from '../lib/slug-echo.mjs';
describe('item 2: one alias echo', () => {
  it('get_market_dcpi_rank answers carry requested_slug + canonical_slug', () => {
    const sc = { market_slug: 'ashburn', _requested_slug: 'northern-virginia', _canonical_slug: 'ashburn', citation: { as_of: '2026-12-08T15:00:00Z' } };
    const out = stampOutreach({ content: [{ type: 'text', text: '{}' }], structuredContent: sc }, 'get_market_dcpi_rank', {}).structuredContent;
    expect(out.requested_slug).toBe('northern-virginia');
    expect(out.canonical_slug).toBe('ashburn');
    expect(withSlugEcho({ market_slug: 'aldie' })).toEqual({ market_slug: 'aldie' });
  });
  it('analyze_site(location=) names the market row it read', async () => {
    const S = await import('../server.mjs');
    const r = S._locationPoint('northern-virginia', 'northern-virginia', { latitude: 39.03, longitude: -77.47, market_slug: 'ashburn', market_name: 'ASHBURN', state: 'VA' });
    expect(r.resolved_from.canonical_slug).toBe('ashburn');
    expect(r.resolved_from.requested_slug).toBe('northern-virginia');
    expect(S._locationPoint('aldie', 'aldie', { latitude: 38.9, longitude: -77.5, market_slug: 'aldie' }).resolved_from.canonical_slug).toBeUndefined();
    expect(slugEcho('Ashburn', 'ashburn')).toEqual({});
  }, 60000);
});
