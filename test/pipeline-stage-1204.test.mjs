// Grok -> Brain 2026-12-04 (#572): "1 pipeline project (construction)" in one phrasing, "no announced projects; TX: 27" in
// another, for the same market. Planner 5.83, on a real server.mjs with a stub backend (no network).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
import { stageRetryArgs, stageNote } from '../lib/pipeline-stage.mjs';

const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.74' };
const row = (project, status, market) => ({ company: 'Example Co', project, capacity: 400, confidence: 'curated', status, market, source_url: 'https://news.example.com/f', as_of: '2026-12-01' });
const ROWS = { 'midland-tx': [row('Vistra campus', 'construction', 'Midland')], 'williston-nd': [row('Western Dakota', 'announced', 'Williston')], 'upper-michigan': [] };
const STATE = { TX: [row('Frontier', 'announced', 'Texas'), row('Abilene', 'construction', 'Abilene')], MI: [row('Holt', 'announced', 'Michigan')] };
const seen = [];
let H, fence;
const sc = (r) => r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text);
const ask = async (intent) => { seen.length = 0; const r = await H.call('/mcp', 'execute_plan', { intent }, PRO); return { o: sc(r), lead: r.msg.result.content[0].text }; };

beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p, req, body, u) => {
    if (p !== '/api/v1/pipeline') return undefined;
    const q = u.searchParams; seen.push(u.search);
    const mk = q.get('market_slug') || q.get('market');
    const st = q.get('status');
    const data = (mk ? ROWS[mk] || [] : STATE[q.get('state')] || []).filter((r) => !st || r.status === st);
    return { status: 200, body: { success: true, count: data.length, total_count: data.length, last_updated: '2026-12-04T10:00:00', data } };
  } });
}, 240_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

describe('a stage the market has nothing at', () => {
  it('three places: says none is announced and the one under construction, never the state in its place', async () => {
    const { o, lead } = await ask('Announced data center projects in Williston ND, Midland-Odessa Texas and Upper Michigan');
    for (const t of [o.intent_answer.headline, lead]) {
      expect(t).toMatch(/Midland–Odessa: no announced pipeline projects on record; 1 (?:pipeline project )?at another stage/);
      expect(t).toContain('Vistra campus (construction)');
      expect(t).toMatch(/Williston, ND: 1 announced pipeline project/);
      expect(t).toMatch(/Upper Michigan \(Upper Peninsula MI\): (?:no|0) announced pipeline projects on record/);
      expect(t).not.toMatch(/TX(?: state-level)?: \d/);
    }
    expect(seen.filter((s) => /state=TX/.test(s))).toEqual([]);
    expect(seen.some((s) => /state=MI/.test(s))).toBe(true);
  }, 120_000);
  for (const [q, cls] of [['Announced data center projects in Midland-Odessa Texas', 'project_list'], ['Proposed data centers in Midland-Odessa Texas', 'facility_search']]) {
    it(`one place: ${q}`, async () => {
      const { o } = await ask(q);
      expect(o.intent_class).toBe(cls);
      expect(o.intent_answer.headline).toMatch(/^No announced project is on record in Midland/);
      expect(o.intent_answer.headline).toMatch(/Vistra campus \([^)]*construction/);
      expect(o.intent_answer.headline).not.toMatch(/Announced or planned in|planned or announced/);
    }, 120_000);
  }
  it('a stage that has projects is read once, unchanged', async () => {
    const { o } = await ask('Announced data center projects in Williston ND');
    expect(o.intent_answer.headline).not.toContain('another stage');
    expect(seen.length).toBe(1);
  }, 120_000);
});

describe('stageRetryArgs', () => {
  const s = { tool: 'get_pipeline', named_pipeline: true };
  const a = { market_slug: 'midland-tx', status: 'announced', min_capacity_mw: 100, limit: 10 };
  const none = { success: true, data: [], total_count: 0 };
  it('drops the stage only', () => expect(stageRetryArgs(s, 'x', a, none, {})).toEqual({ market_slug: 'midland-tx', min_capacity_mw: 100, limit: 10 }));
  it('never on a withheld, failed or non-empty read, a state read, a read with no stage, another class, or with the switch off', () => {
    for (const p of [{ data: [], total_count: 4 }, { data: [], error: 'x' }, { data: [{}] }, null]) expect(stageRetryArgs(s, 'x', a, p, {})).toBe(null);
    expect(stageRetryArgs(s, 'x', { state: 'TX', status: 'announced' }, none, {})).toBe(null);
    expect(stageRetryArgs(s, 'x', { market_slug: 'midland-tx' }, none, {})).toBe(null);
    expect(stageRetryArgs({ tool: 'get_pipeline' }, 'dc_capacity', a, none, {})).toBe(null);
    expect(stageRetryArgs(s, 'x', a, none, { DCHUB_PIPELINE_STAGE_RETRY: '0' })).toBe(null);
    expect(stageNote({}, 'Midland')).toBe('');
  });
});
