// Grok stay-ahead pack 2026-11-28, item 2, on a real server.mjs with a stub backend (no network): a keyless
// "what changed this week" run carries no key-only step and leads with named items; a keyed run keeps its saved-sites
// read; "projects over 500 MW planned in Texas" reads the pipeline with the floor and leads with the named rows.
// Pure tests: test/named-rows-lead-1128.test.mjs.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';

const KEYLESS = { 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.71' };
const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.72' };
const seen = [];
let H, fence;
const sc = (r) => r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text);
const lead = (r) => r.msg.result.content[0].text;

const CHANGES = {
  ok: true, since: '2026-11-22T01:16:55+00:00', generated_at: '2026-11-29T01:16:55+00:00', limit_per_domain: 25,
  counts: { pipeline_new: 25, news_new: 25, transactions_new: 15, facilities_new: 25 },
  counts_at_limit: ['facilities_new', 'news_new', 'pipeline_new'],
  totals_in_window: { pipeline_new: 137, news_new: 412, transactions_new: 15, facilities_new: 60 },
  diff: {
    pipeline_new: [{ operator: 'Example Developer', status: 'announced', first_seen: '2026-11-28T15:35:35+00:00',
      source_url: 'https://news.example.com/p1', headline: 'Example Developer plans a 1 GW campus' }],
    news_new: [{ title: 'Grid upgrades for data centers', published_date: '2026-11-28T22:19:09+00:00', url: 'https://news.example.com/n1' }],
    transactions_new: [], facilities_new: [],
  },
};
const TX_PIPE = { success: true, count: 1, total_count: 1, last_updated: '2026-11-28T10:00:00', data: [
  { company: 'Example Co', project: 'Example Frontier Campus', capacity: 1400, confidence: 'curated', status: 'announced',
    source_url: 'https://news.example.com/f', as_of: '2026-10-01', market: 'Texas' }] };

beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p, req, body, u) => {
    seen.push(p + (u && u.search ? u.search : ''));
    if (p === '/api/v1/changes' || p === '/api/v1/changes/since') return { status: 200, body: CHANGES };
    if (p === '/api/v1/pipeline') return { status: 200, body: TX_PIPE };
    if (p.startsWith('/api/v1/lp/sites') || p.startsWith('/api/v1/saved-sites')) return { status: 200, body: { ok: true, sites: [] } };
    return undefined;
  } });
}, 240_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

describe('execute_plan: named rows lead, keyless plans run no key-only step', () => {
  it('keyless "what changed this week": no list_saved_sites step, and the lead names dated items', async () => {
    const r = await H.call('/mcp', 'execute_plan', { intent: 'What changed this week in data center projects?' }, KEYLESS);
    const o = sc(r);
    expect(o.intent_class).toBe('changes_delta');
    expect(o.executed.map((e) => e.tool)).not.toContain('list_saved_sites');
    expect(o.executed.some((e) => e.status === 'failed')).toBe(false);
    expect(JSON.stringify(o.replay || {})).not.toContain('list_saved_sites');
    expect(lead(r)).not.toMatch(/\b\d+ facilities new\b/);
  }, 120_000);
  it('keyed: the saved-sites read stays in the plan', async () => {
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: 'What changed this week in data center projects?' }, PRO));
    expect(o.executed.map((e) => e.tool)).toContain('list_saved_sites');
  }, 120_000);
  it('Texas over 500 MW: the pipeline with the floor, and the answer leads with the named project', async () => {
    seen.length = 0;
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: 'Which data center projects over 500 MW are planned in Texas?' }, PRO));
    expect(o.intent_class).toBe('project_list');
    expect(o.executed.map((e) => e.tool)).toEqual(['get_pipeline']);
    expect(seen.some((x) => x.startsWith('/api/v1/pipeline') && /min_capacity_mw=500/.test(x) && /state=TX/.test(x))).toBe(true);
    expect(o.intent_answer.headline).toMatch(/^Named TX data-center projects of 500 MW or more, planned or announced \(1 on record\), largest first: Example Frontier Campus \(Example Co, announced, 1,400 MW, news\.example\.com, 2026-10-01\)/);
    expect(o.intent_answer.headline).not.toMatch(/queue/i);
  }, 120_000);
});
