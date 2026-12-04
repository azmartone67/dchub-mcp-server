// 2026-12-04: "Pipeline projects in Silicon Valley" led with 618 projects worldwide; "Dallas-Fort Worth" read Dallas alone.
// Planner 5.86, on a real server.mjs with a stub backend (no network).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
import { pipelineMetro } from '../lib/pipeline-metro.mjs';

const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.75' };
const row = (project, status, market) => ({ company: 'Example Co', project, capacity: 400, confidence: 'curated', status, market, source_url: 'https://news.example.com/f', as_of: '2026-12-01' });
const ROWS = {
  'silicon-valley': [row('SV campus', 'announced', 'San José, California')], 'bay-area': [row('SV campus', 'announced', 'San José, California')],
  'dallas-fort-worth': [row('Dallas campus', 'construction', 'Dallas'), row('Tarrant campus', 'announced', 'Fort Worth, Texas')],
  'raleigh-durham': [row('Durham campus', 'announced', 'Durham, NC')],
};
const seen = [];
let H, fence;
const ask = async (intent) => { seen.length = 0; const r = await H.call('/mcp', 'execute_plan', { intent }, PRO);
  return r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text); };

beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p, req, body, u) => {
    if (p !== '/api/v1/pipeline') return undefined;
    const q = u.searchParams; const mk = q.get('market_slug') || q.get('market'); seen.push(u.search);
    const data = (mk ? ROWS[mk] || [] : [row('Norway campus', 'announced', 'Norway')]).filter((r) => !q.get('status') || r.status === q.get('status'));
    return { status: 200, body: { success: true, count: data.length, total_count: data.length, last_updated: '2026-12-04T10:00:00', data } };
  } });
}, 240_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

describe('a market named for several cities is read whole', () => {
  for (const [q, slug, want] of [
    ['Pipeline projects in Silicon Valley', 'silicon-valley', 'SV campus'],
    ['Announced data center projects in Silicon Valley', 'silicon-valley', 'SV campus'],
    ['Pipeline projects in the Bay Area', 'bay-area', 'SV campus'],
    ['Pipeline projects in Dallas-Fort Worth', 'dallas-fort-worth', 'Tarrant campus'],
    ['Proposed data centers in DFW', 'dallas-fort-worth', 'Tarrant campus'],
    ['List data center pipeline projects in Dallas-Fort Worth, Texas', 'dallas-fort-worth', 'Tarrant campus'],
    ['Pipeline projects in Raleigh-Durham', 'raleigh-durham', 'Durham campus'],
  ]) it(q, async () => {
    const o = await ask(q);
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) { expect(s).toContain(slug); expect(s).not.toMatch(/country=|state=/); }
    expect(o.intent_answer.headline).toContain(want);
    expect(o.intent_answer.headline).not.toContain('Norway');
  }, 120_000);
});

describe('pipelineMetro', () => {
  it('names one market and no other place', () => {
    expect(pipelineMetro('projects in Minneapolis–St. Paul, Minnesota', {}).slug).toBe('minneapolis-st-paul');
    expect(pipelineMetro('projects in Tampa-St. Petersburg', {}).intel).toBe('tampa');
    for (const q of ['projects in Dallas', 'projects in Fort Worth', 'Dallas-Fort Worth and Austin projects', 'Silicon Valley vs Northern Virginia',
      'Silicon Valley companies building in Texas', 'DFW and Silicon Valley projects', '', null]) expect(pipelineMetro(q, {}), String(q)).toBe(null);
    expect(pipelineMetro('projects in DFW', { DCHUB_PIPELINE_METRO: '0' })).toBe(null);
  });
});
