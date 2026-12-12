// Grok 2026-12-11 items 10 and 11 on a real server.mjs with a stub backend (no network): the keyless Frankfurt and
// Northern Virginia capacity answers. Pure tests: test/grok-fixlist-1211.test.mjs.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';

const KEYLESS = { 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.81' };
const sc = (r) => r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text);
const withheldOnly = (t) => t.split(/(?<=[.])\s+(?=[A-Z])/).filter((x) => /withheld/i.test(x));
const PIPE = { success: true, preview_is_partial: true, trial_preview: true, total_count: null, count: null, last_updated: '2026-12-11T10:00:00',
  names_withheld: 'Preview: project names, companies, sources and MW are withheld at this access level.',
  data: [{ status: 'announced', capacity: null, confidence: 'curated', names_withheld: true }] };
let H, fence;
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p) => (p === '/api/v1/pipeline' ? { status: 200, body: PIPE } : undefined) });
}, 240_000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

describe('keyless capacity answers on the real server', () => {
  it('Frankfurt: the answer opens with the coverage limit and says withheld once', async () => {
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: 'Frankfurt data center market: how many projects, how many MW, and are grid connections constrained?' }, KEYLESS));
    expect(o.intent_answer.headline).toMatch(/^Frankfurt \(Germany\) is outside DC Hub's US grid and queue coverage/);
    expect(withheldOnly(o.intent_answer.headline)).toHaveLength(1);
  }, 120_000);
  it('CONTROL Northern Virginia: no coverage sentence', async () => {
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: 'What data center capacity is under construction in Northern Virginia?' }, KEYLESS));
    expect(o.intent_answer.headline).not.toContain('is outside');
    expect(withheldOnly(o.intent_answer.headline).length).toBeLessThanOrEqual(1);
  }, 120_000);
});
