// build-cost-1202.test.mjs: a data-center build-cost question is not a facility search (lib/build-cost.mjs), and a
// Mississippi site is not MISO by state (the north-east is TVA). Live 2026-12-02: the first question led "50 of 26,201 matching
// rows", and the second ran get_retirement_headroom and get_refined_queue on MISO.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildCostAsk, buildCostSequence, buildBuildCostAnswer, BUILD_COST_NOTE } from '../lib/build-cost.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';

const Q = 'What does it cost per MW to build a liquid-cooled AI data center in 2026, and what comparable project budgets are there?';
const ASKS = [Q,
  'data center construction cost per MW in Texas',
  'How much does it cost to build a 25 MW data center in Mississippi?',
  'capex for a hyperscale data center',
  'Budget to build a 25 MW data center at 34.2576, -88.7034',
  'cost to build a data center with 130 kW racks'];
const NOT = [
  'data centers in Dallas',
  'colocation cost per kW in Dallas',
  'how much does it cost to lease data center colocation space versus the cost to build',
  'What does power cost for a data center in Texas?',
  'cost to build a fiber lateral to a data center in Ohio',
  'electricity cost where I want to build a data center in Ohio',
  'land price to build a data center in Phoenix',
  'Where should I build a 100 MW data center?',
  'Which data centers are under construction in Ohio?',
  'data center tax incentives in Virginia that lower construction costs',
  'how much does it cost to build a house'];

const ROW = (title, source, d) => ({ kind: 'news', published_at: `${d}T10:00:00+00:00`, text: title, cite: { title, source, published_at: `${d}T10:00:00`, url: 'https://example.com/a' } });
const CORPUS = { ok: true, count: 3, results: [
  ROW('Data center construction costs soar 13% in 2026', 'CNBC', '2026-11-20'),
  ROW('$2.2B data center tops Central Ohio\'s largest 2026 construction projects', 'The Business Journals', '2026-10-29'),
  ROW('Operator opens a new campus', 'DCD', '2026-11-01')] };

describe('the ask', () => {
  it.each(ASKS)('is a build-cost ask: %s', (t) => expect(buildCostAsk(t)).toBe(true));
  it.each(NOT)('is another question: %s', (t) => expect(buildCostAsk(t)).toBe(false));
  it('reads the state incentive only when a state is named', () => {
    expect(buildCostSequence({ text: Q }).map((s) => s.tool)).toEqual(['semantic_search', 'semantic_search']);
    const ms = buildCostSequence({ text: Q, state: 'MS' });
    expect(ms[2]).toMatchObject({ tool: 'get_tax_incentives', args_hint: { state: 'MS' } });
    expect(ms[1].args_hint.query).toContain('in Mississippi');
  });
});

describe('the answer', () => {
  const step = (n, r) => ({ step: n, tool: 'semantic_search', status: 'executed', args: {}, result: r });
  it('says DC Hub holds no unit cost, then names dated sources, and never a $/MW', () => {
    const a = buildBuildCostAnswer({ intent: Q, intent_class: 'build_cost' }, [step(1, CORPUS), step(2, CORPUS)], null);
    expect(a.headline.startsWith(BUILD_COST_NOTE)).toBe(true);
    expect(a.headline).toContain('"Data center construction costs soar 13% in 2026" (CNBC, 2026-11-20)');
    expect(a.headline).not.toContain('Operator opens');
    expect(a.headline.match(/soar 13%/g)).toHaveLength(1);
    expect(a.as_of).toBe('2026-10-29');
    expect(a.headline.replace(BUILD_COST_NOTE, '')).not.toMatch(/\/\s?MW|per MW/);
  });
  it('says so when the search returned nothing, and is null for another class', () => {
    const a = buildBuildCostAnswer({ intent: Q, intent_class: 'build_cost' }, [{ ...step(1, null), status: 'timed_out' }], null);
    expect(a.headline).toContain('returned nothing to cite');
    expect(buildBuildCostAnswer({ intent: Q, intent_class: 'facility_search' }, [step(1, CORPUS)], null)).toBeNull();
  });
});

it('fiber with no listed carrier but FCC fiber close by is not said as "unknown"', () => {
  const [f] = factsFromStep('get_fiber_readiness', { lat: 34.2576, lon: -88.7034, radius_km: 50, near_net_bucket: 'unknown',
    carrier_data_coverage: 'none_listed_fiber_nearby', fiber_coverage_km: 0.4 }, {});
  expect(f.text).toContain('FCC filings show fiber service 0.4 km away');
  expect(f.text).not.toContain('unknown');
});

describe('execute_plan on a stub backend', () => {
  const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.83' };
  let H, fence, S;
  const seen = [];
  const sc = (r) => r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text);
  beforeAll(async () => {
    fence = fenceNetwork();
    H = await startHarness({ extraRoutes: async (p, req, body, u) => {
      seen.push(p + (u ? u.search : ''));
      return /rag|semantic/.test(p) ? { status: 200, body: CORPUS } : undefined;
    } });
    process.env.VITEST = process.env.VITEST || '1';
    S = await import('../server.mjs');
  }, 240_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

  it('the planner routes every build-cost phrasing to build_cost and none of the others', () => {
    for (const t of ASKS) expect(S._planQuery(t, {}).intent_class, t).toBe('build_cost');
    for (const t of NOT) expect(S._planQuery(t, {}).intent_class, t).not.toBe('build_cost');
    expect(S._planQuery('data centers in Dallas', {}).intent_class).toBe('facility_search');
  });

  it('the build-cost question leads with the cost answer, not a facility list', async () => {
    const r = await H.call('/mcp', 'execute_plan', { intent: Q }, PRO);
    const o = sc(r);
    expect(o.intent_class).toBe('build_cost');
    expect(o.executed.map((e) => e.tool)).not.toContain('search_facilities');
    expect(o.intent_answer.headline.startsWith(BUILD_COST_NOTE)).toBe(true);
    expect(o.intent_answer.headline).toContain('CNBC, 2026-11-20');
    expect(r.msg.result.content.map((b) => b.text).join('\n')).not.toMatch(/matching rows/);
  }, 120_000);

  it('a Mississippi site is held to MISO or SERC, so no single grid is injected', () => {
    expect(S._STATE_ISO_META.MS).toEqual(['MISO', 'SERC']);
    const set = S._execConstraintIsoSet('Evaluate power for a 25 MW data center in Tupelo, Mississippi', {}, { stateFromPlace: 'MS' });
    expect(set).toEqual(['MISO', 'SERC']);
  });
});
