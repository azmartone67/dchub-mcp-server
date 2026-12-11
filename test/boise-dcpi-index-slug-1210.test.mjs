// ── execute_plan: a DCPI market missing from _CITY_ISO_META still binds (Grok verifier 2026-12-10, #119477) ──
//
// Live: "Where can I get 200 MW of power near Boise, Idaho within 30 months?" ran get_market_dcpi_rank
// skipped_unresolved (missing market_slug) and the headline said no DCPI read was produced, while
// get_market_dcpi_rank / analyze_site / /markets/boise all say CAUTION. _execConstraintSlug reads only the
// hand-kept city table; the DCPI index (lib/dcpi-market-match.mjs) has boise.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';

describe('execute_plan: Boise resolves to its DCPI market', () => {
  let H, fence;
  const routes = (p) => {
    if (/dcpi/.test(p) && /boise/.test(p)) {
      return { status: 200, body: { market_slug: 'boise', market_name: 'Boise', iso: 'WECC', verdict: 'CAUTION',
                                    composite_score: 47.1, as_of: '2026-12-10T06:00:00Z', computed_at: '2026-12-10T06:00:00Z' } };
    }
    return undefined;
  };
  async function plan(intent) {
    const r = await H.call('/mcp', 'execute_plan', { intent }, { 'user-agent': 'test-client' });
    const sc = r.msg && r.msg.result && r.msg.result.structuredContent;
    const text = r.msg && r.msg.result && r.msg.result.content && r.msg.result.content[0] && r.msg.result.content[0].text;
    return sc || (text ? JSON.parse(text) : null);
  }
  beforeAll(async () => { fence = fenceNetwork(); H = await startHarness({ extraRoutes: routes }); }, 240_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });

  it('the DCPI step runs for boise, not skipped_unresolved', async () => {
    const o = await plan('Where can I get 200 MW of power near Boise, Idaho within 30 months?');
    expect(o && o._entity).toBe('plan_execution');
    const dcpi = o.executed.filter((e) => e.tool === 'get_market_dcpi_rank');
    expect(dcpi.length).toBeGreaterThan(0);
    expect(dcpi[0].status).not.toBe('skipped_unresolved');
    expect(dcpi[0].args && dcpi[0].args.market_slug).toBe('boise');
    expect(fence.foreign).toEqual([]);
  }, 120_000);
});

describe('_execDcpiIndexSlug', () => {
  let S;
  beforeAll(async () => { S = await import('../server.mjs'); }, 240_000);
  it('binds one unambiguous hit and nothing else', () => {
    expect(S._execDcpiIndexSlug('200 MW near Boise, Idaho')).toBe('boise');
    expect(S._execDcpiIndexSlug('200 MW in Columbus, Georgia')).toBe(null);   // tracked name, other state
    expect(S._execDcpiIndexSlug('300 MW in Pennsylvania')).toBe(null);
    expect(S._execDcpiIndexSlug('')).toBe(null);
  });
});
