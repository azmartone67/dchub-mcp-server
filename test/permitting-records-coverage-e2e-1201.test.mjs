// permitting-records-coverage-e2e-1201.test.mjs — dec-morat (2026-12-01) on a real server.mjs with a stub backend shaped
// like the live /api/v1/permitting/intel rows: the TX moratorium lead lists every row with status, date and source URL
// and carries records[] and coverage; a rezoning-vote ask routes to permitting (it ran discover_tools alone), reads the
// dated local reports and says vote coverage is missing, never "none". Pure: permitting-records-coverage-1201.test.mjs.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
import { planLeadText } from '../lib/plan-lead-text.mjs';

const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.38' };
const R = (o) => ({ as_of_basis: 'source_publish_date', country: 'US', row_status: 'published', source_url_status: 'resolved', market_slug: null, stance: null, ...o });
const TX = [
  R({ id: 3770, class: 'moratorium', jurisdiction: 'Fort Worth', state: 'TX', stage: 'speculative', scope: 'local', as_of: '2026-11-12', effective_date: '2026-11', source_url: 'https://www.wfaa.com/fw' }),
  R({ id: 2802, class: 'moratorium', jurisdiction: 'Denton', state: 'TX', stage: 'proposed', scope: 'local', as_of: '2026-10-28', effective_date: '2026-10', source_url: 'https://communityimpact.com/denton' }),
  R({ id: 2700, class: 'moratorium', jurisdiction: 'Brownsville', state: 'TX', stage: 'proposed', scope: 'local', as_of: '2026-10-08', effective_date: '2026-10', source_url: 'https://texasborderbusiness.com/bv' }),
];
const VA = [
  R({ id: 3990, class: 'moratorium', jurisdiction: 'Loudoun County', state: 'VA', stage: 'enacted', scope: 'local', as_of: '2026-11-18', effective_date: '2026-11-17', source_url: 'https://www.loudounnow.com/pause' }),
];
const LS = [
  R({ id: 4426, class: 'local_sentiment', jurisdiction: 'Loudoun County', state: 'VA', stance: 'opposed', as_of: '2026-11-24', title: 'Loudoun Faces Lawsuit For Rejecting 2 Data Centers', source_url: 'https://www.bisnow.com/loudoun' }),
  R({ id: 4300, class: 'local_sentiment', jurisdiction: 'Botetourt County', state: 'VA', stance: 'opposed', as_of: '2026-11-23', title: 'Botetourt ruling', source_url: 'https://example.org/b' }),
];
const full = (records) => ({ ok: true, count: records.length, records, page: { total: records.length } });
const seen = [];
let H, fence;
const sc = (r) => r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text);
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p, req, body, u) => {
    if (p !== '/api/v1/permitting/intel') return undefined;
    seen.push(u.search);
    const cls = u.searchParams.get('class'); const st = u.searchParams.get('state');
    if (cls === 'moratorium') return { status: 200, body: full(st === 'VA' ? VA : st === 'TX' ? TX : []) };
    if (cls === 'legislation') return { status: 200, body: { ok: true, class: 'legislation', loaded: false, count: null, bills: [] } };
    if (cls === 'local_sentiment') return { status: 200, body: full(st === 'VA' ? LS : []) };
    return { status: 200, body: { ok: true, count: 0, records: [], page: { total: 0 } } };
  } });
}, 240_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

describe('dec-morat permitting records and coverage (real server.mjs, stub backend)', () => {
  it('TX moratorium ask: every listed row has status, date and source URL; records[] and coverage ride intent_answer', async () => {
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: 'Which Texas jurisdictions have a data center moratorium?' }, PRO));
    expect(o.intent_class).toBe('permitting');
    const ia = o.intent_answer;
    for (const s of ['Fort Worth, TX (speculative, as of 2026-11-12) https://www.wfaa.com/fw', 'Denton, TX (proposed, as of 2026-10-28) https://communityimpact.com/denton',
      'Brownsville, TX (proposed, as of 2026-10-08) https://texasborderbusiness.com/bv']) expect(ia.headline).toContain(s);
    expect(ia.headline).toMatch(/Coverage: moratorium records: newest 2026-11-12 \(\d+ days? old\); zoning records: none on record for TX; bill status: not covered \(feed not loaded\)\./);
    expect(ia.records.map((r) => r.jurisdiction.name)).toEqual(['Fort Worth', 'Denton', 'Brownsville']);
    expect(ia.records[0]).toMatchObject({ kind: 'moratorium', status: 'speculative', source_url: 'https://www.wfaa.com/fw', as_of: '2026-11-12', linked_project: null });
    expect(ia.coverage.map((c) => c.status)).toEqual(['on_record', 'none_on_record', 'not_covered']);
    expect(planLeadText(o)).toMatch(/^3 jurisdictions with a data-center moratorium record on record in TX/);
  }, 120_000);

  it('Loudoun rezoning-vote ask routes to permitting, reads local reports, says vote coverage is missing (not none)', async () => {
    seen.length = 0;
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: 'Any data center rezoning votes in Loudoun County, VA?' }, PRO));
    expect(o.intent_class).toBe('permitting');
    expect(o.executed.filter((e) => e.tool === 'get_permitting_intel').map((e) => e.args.class))
      .toEqual(['moratorium', 'legislation', 'zoning', 'local_sentiment']);
    expect(seen).toContain('?state=VA&class=local_sentiment');
    const ia = o.intent_answer;
    expect(ia.headline).toMatch(/^DC Hub does not track zoning or rezoning votes as their own dated records, so it cannot list votes for Loudoun County, VA: that is missing coverage, not a finding that no vote took place\./);
    expect(ia.headline).toContain('2026-11-24: Loudoun Faces Lawsuit For Rejecting 2 Data Centers (opposed) https://www.bisnow.com/loudoun');
    expect(ia.headline).not.toContain('Botetourt');
    expect(ia.coverage.find((c) => c.layer === 'zoning_votes').status).toBe('not_covered');
    expect(fence.foreign).toEqual([]);
  }, 120_000);
});
