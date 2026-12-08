// grok-fixall-1205-e2e.test.mjs: planner 5.88 through the real server (companion of grok-fixall-1205.test.mjs).
// No static import of server.mjs: the harness sets the backend base before importing it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
// The names hold is off by default since owner 2026-12-08 ("Show names, keep DCPI"); this file pins the hold itself,
// which DCHUB_PREVIEW_NAMES_HOLD=1 still restores (lib/facility-preview-names.mjs previewNamesHoldOn).
process.env.DCHUB_PREVIEW_NAMES_HOLD = '1';

const LEASABLE_FIRST_HEADER = 'x-dchub-plan-leasable-first';
const fac = (provider, name = `${provider} Phoenix`) => ({ provider, name, slug: name.toLowerCase().replace(/\W+/g, '-'), as_of: '2026-03-30' });
const INTEL = { market: { name: 'Phoenix' }, as_of: '2026-12-04', stats: { facility_count: 244, mw_reporting_count: 36, total_power_mw: 3291 },
  siting: { mw: { verified: { operational_mw: 1152, under_construction_mw: 557 } } } };
const PHX_Q = 'Who are the main colocation providers in Phoenix, how much capacity do they have, and how much is being added?';

describe('end to end, keyless', () => {
  let H; let fence;
  const answer = async (intent) => (await H.call('/mcp', 'execute_plan', { intent }, { 'user-agent': 'test-client' })).msg.result.structuredContent;
  beforeAll(async () => {
    fence = fenceNetwork();
    H = await startHarness({ env: { DCHUB_DCPI_HOLD_KEYLESS: '1', DCHUB_PLAN_FACILITY_LEAD_V1: '1', DCHUB_PREVIEW_NAMES_HOLD: '1' }, extraRoutes: (p, _rq, _b, u) => {
      if (p === '/api/v1/facilities') return { data: [fac('Microsoft'), fac('Google'), fac('Amazon Web Services'), fac('Vantage Data Centers'), fac('QTS'), fac('Flexential')] };
      if (p === '/api/v1/markets/phoenix') return INTEL;
      if (p === '/api/v1/site-selection/canvas') {
        const r = (market, slug, state, iso) => ({ market, slug, state, iso, verdict: 'BUILD', excess_power_score: 70 });
        return { ok: true, matched: 5, shortlist: [r('Midland–Odessa', 'midland-tx', 'TX', 'ERCOT'), r('Phoenix', 'phoenix', 'AZ', 'WECC'), r('Williston', 'williston-nd', 'ND', 'MISO'),
          r('Cheyenne', 'cheyenne', 'WY', 'PACE'), r('Kansas City', 'kansas-city', 'MO', 'SPP')].slice(0, Number(u.searchParams.get('limit')) || 12) };
      }
      return undefined;
    } });
  }, 240_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });
  // Owner 2026-12-06 (lib/facility-preview-names.mjs): the keyless preview (3 of 6 rows) names no facility or operator;
  // the providers line says the names are withheld. The leasable-first order is checked on a keyed read below.
  it('Phoenix: a keyless preview names no provider from its rows and says they are withheld', async () => {
    const o = await answer(PHX_Q);
    expect(o.intent_answer.headline).toContain('facility names and operators are withheld at this access level');
    expect(JSON.stringify(o.intent_answer)).not.toMatch(/Vantage|QTS|Flexential|Microsoft/);
  }, 120_000);
  it('a plain facility search keeps the order it was given (keyed, so the rows carry names)', async () => {
    const r = await H.call('/mcp', 'search_facilities', { query: 'Phoenix' }, { 'user-agent': 'test-client', 'x-api-key': PRO_KEY, [LEASABLE_FIRST_HEADER]: '0' });
    expect(r.raw.indexOf('Microsoft')).toBeGreaterThan(-1);
    expect(r.raw.indexOf('Microsoft')).toBeLessThan(r.raw.indexOf('Vantage'));
  }, 120_000);
  it('50 MW in the US: the headline names places, and the queue step reads their grid', async () => {
    const o = await answer('Where can I get 50 MW of colocation or powered capacity with power in under 24 months in the US, and what do grid headroom and the interconnection queue look like there?');
    expect(o.intent_answer.headline).toMatch(/Cheyenne.*Kansas City/);
    expect(JSON.stringify(o.intent_answer)).not.toMatch(/Midland|Williston|Phoenix/);
    expect(o.executed.filter((e) => e.tool === 'get_interconnection_queue').map((e) => e.args.iso)).toEqual(['SPP']);
  }, 120_000);
  it('a parcel number: not held, who to ask, no out-of-area record', async () => {
    const o = await answer('What is the zoning for parcel 137-12-002 in Maricopa County?');
    expect(o.intent_answer.headline).toMatch(/^DC Hub does not hold this parcel's zoning\. Ask /);
    expect(o.intent_answer.permit_check).toBeUndefined();
  }, 120_000);
});
