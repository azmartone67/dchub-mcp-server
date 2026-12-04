// Grok 2026-12-03 (6:05 PM recheck), planner 5.79, on a real server.mjs with a stub backend and on the planner.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
import { marketLines, barePlacesAsk } from '../lib/multi-market.mjs';
import { planLeadText, planLeadHasNoFigure } from '../lib/plan-lead-text.mjs';

const FIVE = 'Columbus, Dallas, Phoenix, Atlanta or Chicago for 20 MW';
let _planQuery;   // loaded after the harness, which points server.mjs at the stub backend
const plan = (q) => _planQuery(q, {});
const args = (q, tool) => plan(q).recommended_sequence.filter((s) => s.tool === tool).map((s) => s.args_hint);

const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.71' };
const ANON = { 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.72' };
let H, fence;
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p) => {
    const m = /^\/api\/v1\/dcpi\/scores\/([a-z-]+)/.exec(p);
    return m ? { status: 200, body: { market_slug: m[1], market_name: m[1], verdict: 'AVOID', composite_score: 20, computed_at: '2026-12-04T00:22:32+00:00', published: true } } : undefined;
  } });
  ({ _planQuery } = await import('../server.mjs'));
}, 240_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

describe('the plan', () => {
  it('market names with a size are an outlook on each market', () => {
    for (const q of ['Columbus or Dallas', 'Columbus or Dallas for 20 MW', 'Columbus OH or Dallas TX', 'Columbus OH or Dallas TX for 20MW', '20 MW: Columbus or Dallas', 'Columbus or Dallas for a 20 MW load?']) {
      expect(plan(q).intent_class, q).toBe('market_outlook');
      expect(args(q, 'get_market_dcpi_rank').map((a) => a.market_slug), q).toEqual(['columbus', 'dallas']);
    }
    for (const q of ['weather in Dallas and Columbus for 20 MW', 'dinner in Dallas or Columbus']) expect(plan(q).intent_class, q).toBe('unknown');
    expect(barePlacesAsk('Dallas 20 people', ['dallas'])).toBe(false);
  });
  it('five markets are unresolved, and the note names them and the way on', () => {
    const u = plan(FIVE).unresolved;
    expect(u.kind).toBe('multiple_markets');
    expect(u.note).toBe('The question names 5 markets (Columbus, Dallas, Phoenix, Atlanta, Chicago) and one answer reads up to 4, so no market was read: it does not substitute another market. Ask again naming 4 or fewer.');
  });
});

it('markets past the cap are said first, never dropped', () => {
  const five = ['columbus', 'dallas', 'phoenix', 'atlanta', 'chicago'];
  const a = marketLines(five, []);
  expect(a.lines[0]).toBe('Not read: Chicago. One answer reads up to 4 markets; ask about the rest separately.');
  expect(a.lines).toHaveLength(5);
  expect(marketLines(five.slice(0, 4), []).lines).toHaveLength(4);
});

it('the unresolved note is the lead only when no figure came back, and is not a figure', () => {
  const u = { kind: 'multiple_markets', note: 'The question names 5 markets (A, B) and one answer reads up to 4, so no market was read.' };
  const p = { _entity: 'plan_execution', intent: FIVE, executed: [{ step: 1, tool: 'discover_tools', status: 'executed', result: {} }], unresolved: u };
  expect(planLeadText(p)).toMatch(/^The question names 5 markets/);
  expect(planLeadHasNoFigure(p)).toBe(true);
  expect(planLeadText({ ...p, intent_answer: { headline: 'Columbus: DCPI AVOID (as of 2026-12-03).' } })).toMatch(/^Columbus: DCPI AVOID/);
});

describe('execute_plan on a real server', () => {
  // the lead text is a late dispatch step, off in this lane: run on the payload it served
  const ask = async (intent, h) => { const sc = (await H.call('/mcp', 'execute_plan', { intent }, h)).msg.result.structuredContent;
    return { text: planLeadText(sc), sc }; };

  for (const [who, h] of [['keyless', ANON], ['keyed', PRO]]) {
    it(`${who}: the size rides with the two verdicts`, async () => {
      const a = await ask('Columbus or Dallas for 20 MW', h);
      expect(a.sc.intent_class).toBe('market_outlook');
      expect(a.text).toMatch(/Columbus: DCPI AVOID.*Dallas: /s);
      expect(a.text).toContain('not sized to 20 MW');
    }, 120_000);
    it(`${who}: five markets say why none was read, in the text`, async () => {
      expect((await ask(FIVE, h)).text).toContain('one answer reads up to 4, so no market was read');
    }, 120_000);
    it(`${who}: a five-market comparison says which was not read`, async () => {
      const a = await ask('Compare Columbus, Dallas, Phoenix, Atlanta and Chicago', h);
      expect(a.text).toContain('Not read: Chicago.');
      expect(a.text).toContain('Atlanta: DCPI AVOID');
    }, 120_000);
  }
});
