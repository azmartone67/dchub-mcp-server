// plan_query step access -> access_level (owner 2026-11-30, lib/plan-step-access.mjs).
import { describe, it, expect, afterEach } from 'vitest';
import * as P from '../lib/plan-step-access.mjs';
import * as S from '../server.mjs';

const seq = () => [
  { step: 1, tool: 'rank_markets', depends_on: [], args_hint: { limit: 10 }, access: 'paid' },
  { step: 2, tool: 'get_market_dcpi_rank', depends_on: [1], access: 'free' },
  { step: 3, tool: 'export_dataset', depends_on: [2], access: 'pro' },
];
const planResult = () => {
  const sc = { intent: 'x', recommended_sequence: seq(), tier_preview: { free_steps: 1, gated_steps: 2 },
    access: { status: 'partial', completed: [], withheld: [] } };
  return { structuredContent: sc, content: [{ type: 'text', text: JSON.stringify(sc) + '\n\nTell the user: two steps return previews.' }] };
};

describe('lib/plan-step-access.mjs', () => {
  it('a step\'s access becomes access_level, same key position, neutral word', () => {
    const out = P.planStepAccessResult(planResult()).structuredContent.recommended_sequence;
    expect(out.map((s) => s.access_level)).toEqual(['keyed', 'open', 'keyed']);
    for (const s of out) expect(s).not.toHaveProperty('access');
    expect(Object.keys(out[0])).toEqual(['step', 'tool', 'depends_on', 'args_hint', 'access_level']);
  });
  it('leaves a non-step access (the commercial-wall block) and unknown values alone', () => {
    const sc = P.planStepAccessResult(planResult()).structuredContent;
    expect(sc.access).toEqual({ status: 'partial', completed: [], withheld: [] });
    const odd = { structuredContent: { steps: [{ tool: 'x', access: 'partial' }, { name: 'y', access: 'free' }] } };
    expect(P.planStepAccessResult(odd)).toBe(odd);
  });
  it('the text block: same JSON renamed, the prose after it byte for byte', () => {
    const r = planResult();
    const out = P.planStepAccessResult(r);
    const t = out.content[0].text;
    expect(t).toBe(JSON.stringify(out.structuredContent) + '\n\nTell the user: two steps return previews.');
    expect(t).not.toMatch(/"access":"(free|paid|pro)"/);
  });
  it('idempotent; the same object when there is nothing to rename; kill switch', () => {
    const once = P.planStepAccessResult(planResult());
    expect(P.planStepAccessResult(once)).toBe(once);
    const clean = { structuredContent: { a: 1 }, content: [{ type: 'text', text: 'hi' }] };
    expect(P.planStepAccessResult(clean)).toBe(clean);
    expect(P.planStepAccessLevelOn({})).toBe(true);
    expect(P.planStepAccessLevelOn({ DCHUB_PLAN_STEP_ACCESS_LEVEL: '0' })).toBe(false);
  });
});

describe('server.mjs _planStepAccessStep: which callers', () => {
  afterEach(() => { delete process.env.DCHUB_PLAN_STEP_ACCESS_LEVEL; });
  it('bare /mcp: renamed', () => {
    const out = S._planStepAccessStep(planResult(), { platform: 'claude-code', path: '/mcp' });
    expect(out.structuredContent.recommended_sequence[0].access_level).toBe('keyed');
  });
  it('untouched: ChatGPT, Claude directory, core, Grok, /mcp/grok path, loopback, kill switch', () => {
    const seats = [{ profile: 'chatgpt_directory' }, { platform: 'chatgpt' }, { profile: 'claude_directory' }, { profile: 'core_profile' },
      { platform: 'grok' }, { path: '/mcp/grok', platform: 'claude-code' }, { loopback_step: true }];
    for (const c of seats) expect(S._planStepAccessStep(planResult(), c).structuredContent.recommended_sequence[0].access, JSON.stringify(c)).toBe('paid');
    process.env.DCHUB_PLAN_STEP_ACCESS_LEVEL = '0';
    expect(S._planStepAccessStep(planResult(), { platform: 'claude-code' }).structuredContent.recommended_sequence[0].access).toBe('paid');
  });
});
