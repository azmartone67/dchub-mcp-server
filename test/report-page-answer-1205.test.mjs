// report-page-answer-1205.test.mjs -- the /r/a/<id> page of a Claude / ChatGPT answer has the answer on it.
// Those surfaces carry no intent_answer, facts or fact_header (frozen reviewed copy), and the page read only those
// fields: "What data center projects are in the Midland-Odessa pipeline?" got a question and a source list.
// The page's answer is composed for the page alone; what the client receives does not change.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as PR from '../lib/plan-report.mjs';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';

const Q = 'What data center projects are in the Midland-Odessa pipeline and how many MW?';
const project = (name, mw, status, url) => ({ project: name, company: name.split(' — ')[0], capacity: mw, confidence: 'reported',
  capacity_basis: 'stated_in_source: the MW extracted from the linked article; not verified by DC Hub',
  market: name.split(' — ')[1], status, source_url: url, as_of: '2026-12-03', type: 'wholesale' });
const PIPE = [project('Vistra — Midland, Texas', 486, 'construction', 'https://www.powermag.com/a/'),
  project('New Era — Ector County, Texas', 250, 'announced', 'https://www.datacenterdynamics.com/b/')];
const pipeline = { success: true, _entity: 'pipeline', count: 2, total_count: 2, data: PIPE, pipeline: PIPE,
  confidence_coverage: { curated_count: 0, reported_count: 2 }, last_updated: '2026-12-04T00:00:00Z',
  scope: { market: 'Midland–Odessa', requested: 'midland-tx' } };

const plan = (over = {}) => ({
  content: [{ type: 'text', text: '{"_entity":"plan_execution"}' }],
  structuredContent: { _entity: 'plan_execution', ok: true, intent: Q, intent_class: 'dc_capacity', executed: [
    { step: 1, tool: 'get_pipeline', args: { market: 'midland-tx' }, status: 'executed', result: pipeline },
    { step: 2, tool: 'search_facilities', args: {}, status: 'executed', result: { success: true, count: 1,
      data: [{ name: 'Equinix Hampton xScale Campus', city: 'Hampton', state: 'GA', as_of: '2026-03-30' }] } },
  ], ...over },
});
const composed = { intent: Q, answer: { headline: 'Vistra 486 MW; New Era 250 MW.', facts: [{ text: 'Vistra 486 MW', tool: 'get_pipeline' }] } };

describe('buildReportPayload on a surface with no answer blocks', () => {
  it('uses the answer composed for the page', () => {
    const r = plan();
    const before = JSON.stringify(r);
    const p = PR.buildReportPayload(r, { composed });
    expect(p.headline).toBe('Vistra 486 MW; New Era 250 MW.');
    expect(p.facts).toEqual([{ text: 'Vistra 486 MW', tool: 'get_pipeline' }]);
    expect(JSON.stringify(r)).toBe(before);
  });
  it('with a held-back step, keeps only facts from tools that came back in full, and no headline', () => {
    const two = { intent: Q, answer: { headline: 'SECRET 999 MW', facts: [{ text: 'Vistra 486 MW', tool: 'get_pipeline' },
      { text: 'SECRET 999 MW', tool: 'get_market_intel' }] } };
    const ex = (depth, status = 'executed') => [...plan().structuredContent.executed, { step: 3, tool: 'get_market_intel', args: { market: 'x' }, status, result: {}, ...depth }];
    for (const over of [{ executed: ex({ depth: 'preview' }) }, { executed: ex({}, 'gated_preview') },
      { executed: ex({ result: { gated: true } }) },
      { executed: ex({}), first_full_answer_used: { held_back: [{ step: 'get_market_intel', held: 'x' }] } },
      { executed: ex({}), first_full_answer_used: { held_back_steps: [3] } },
      { executed: ex({}), first_full_answer_used: { held_back_steps: ['get_market_intel'] } }]) {
      const p = PR.buildReportPayload(plan(over), { composed: two });
      expect(p.facts).toEqual([{ text: 'Vistra 486 MW', tool: 'get_pipeline' }]);
      expect(p.held_back).toBe(true);
      expect(JSON.stringify(p)).not.toContain('999');
    }
  });
  it('a held-back entry that names no step of the plan keeps none of the composed facts', () => {
    const p = PR.buildReportPayload(plan({ first_full_answer_used: { held_back_steps: ['something else'] } }), { composed });
    expect((p.facts || []).map((f) => f.text)).not.toContain('Vistra 486 MW');
    expect(p.headline).toBeUndefined();
  });
  it('never uses the answer to another question', () => {
    const p = PR.buildReportPayload(plan(), { composed: { ...composed, intent: 'another question' } });
    expect(p.headline).toBeUndefined();
    expect(JSON.stringify(p)).not.toContain('New Era 250 MW');
  });
  it('without it, the facts come from the steps the caller was given, and not from a facility search with no place', () => {
    const p = PR.buildReportPayload(plan());
    expect(p.facts.some((f) => f.tool === 'get_pipeline')).toBe(true);
    expect(JSON.stringify(p)).not.toContain('Hampton');
  });
  it("leaves the main endpoint's own answer alone", () => {
    const p = PR.buildReportPayload(plan({ intent_answer: { headline: 'Own headline.' } }), { composed });
    expect(p.headline).toBe('Own headline.');
    expect(p.facts).toBeUndefined();
  });
  it('a long headline ends at a whole sentence; the pointer at the JSON block is not on the page', () => {
    const p = PR.buildReportPayload(plan({ intent_answer: { headline: 'A'.repeat(400) + '. ' + 'B 486 MW '.repeat(60) } }));
    expect(p.headline).toBe('A'.repeat(400) + '.');
    const r = plan();
    r.content[0] = { type: 'text', text: 'ERCOT 461 GW. Full answer: the JSON in the next content block (also structuredContent), with every step, its replay and citations.' };
    expect(PR.buildReportPayload(r).lead).toBe('ERCOT 461 GW.');
  });
  it('a report with nothing on it is not linked', async () => {
    let calls = 0;
    const r = plan({ executed: [{ step: 1, tool: 'search_facilities', args: {}, status: 'executed', result: { data: [] } }] });
    const out = await PR.planReportStep(r, 'execute_plan', { env: { DCHUB_PLAN_REPORT_LINK: '1' }, mint: async () => { calls += 1; return null; } });
    expect(out).toBe(r);
    expect(calls).toBe(0);
  });
});

describe('the real server, per surface', () => {
  let H, fence, _setPlanReportMintForTest; const got = {}; const ENV = ['DCHUB_PLAN_REPORT_LINK', 'DCHUB_PLAN_REPORT_LINK_PROFILES'];
  const prev = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  const run = async (path) => {
    const hdr = { 'user-agent': 'generic-agent', 'x-api-key': PRO_KEY, 'x-test-remote': '1' };
    const sid = (await H.init(path, 'generic-agent', hdr)).headers.get('mcp-session-id');
    return (await H.call(path, 'execute_plan', { intent: Q }, { ...hdr, ...(sid ? { 'mcp-session-id': sid } : {}) })).raw;
  };
  beforeAll(async () => {
    fence = fenceNetwork();
    H = await startHarness({ extraRoutes: (p) => (/pipeline/.test(p) ? pipeline : undefined) });
    _setPlanReportMintForTest = H.S._setPlanReportMintForTest;
    // The harness calls from 127.0.0.1, which the server reads as one of its own plan steps (no report). A call marked
    // x-test-remote is shown to it as a remote caller; the plan's real loopback steps keep their address.
    const handle = H.S.app.handle.bind(H.S.app);
    H.S.app.handle = (req, res, next) => {
      Object.defineProperty(req.socket, 'remoteAddress', { configurable: true, value: req.headers['x-test-remote'] ? '203.0.113.7' : '127.0.0.1' });
      return handle(req, res, next);
    };
    for (const path of ['/mcp/claude', '/mcp/chatgpt', '/mcp']) {
      let body = null;
      _setPlanReportMintForTest(async (b) => { body = b; return { report_url: 'https://dchub.cloud/r/a/' + b.id }; });
      process.env.DCHUB_PLAN_REPORT_LINK = '1'; process.env.DCHUB_PLAN_REPORT_LINK_PROFILES = 'claude,chatgpt';
      const on = await run(path);
      process.env.DCHUB_PLAN_REPORT_LINK = '0';
      got[path] = { on, off: await run(path), body };
    }
  }, 240_000);
  afterAll(async () => {
    if (_setPlanReportMintForTest) _setPlanReportMintForTest(null);
    for (const k of ENV) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
    if (H) await H.stop(); if (fence) fence.restore();
  });
  for (const path of ['/mcp/claude', '/mcp/chatgpt', '/mcp']) {
    it(`${path}: the page names both projects and their MW`, () => {
      const blob = JSON.stringify(got[path].body.payload);
      for (const t of ['Vistra', '486', 'New Era', '250']) expect(blob, t).toContain(t);
    });
  }
  for (const path of ['/mcp/claude', '/mcp/chatgpt']) {
    it(`${path}: the client still receives no answer blocks`, () => {
      expect(got[path].on).toContain('/r/a/');
      for (const raw of [got[path].on, got[path].off]) {
        expect(raw).toMatch(/plan_execution/);
        for (const k of ['intent_answer', 'fact_header', '_reportAnswer', 'Named Midland']) expect(raw, k).not.toContain(k);
      }
    });
  }
});
