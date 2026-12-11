// Daily lead 2026-12-11, item 1 (xd-a Aurora, CO): a capacity_grid pick on WECC printed a raw tool call in its
// evidence line ("... and the state's queue is get_refined_queue {state:"CO"}."). The line now says the state's queue
// slice in words: the count with its date when the plan read it, else that it was not read. No tool name, no braces.
import { describe, it, expect } from 'vitest';
import { noRtoReason, buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';

const RAW_CALL = /\bget_[a-z_]+|[{}]/;

describe('no-RTO pick line: no tool call', () => {
  it('WECC pick without a state queue read says the slice was not read', () => {
    const t = noRtoReason({ iso: 'WECC', state: 'CO' });
    expect(t).toMatch(/^WECC is a reliability region with no ISO queue feed in DC Hub/);
    expect(t).toContain('the CO queue slice was not read in this run');
    expect(t).not.toMatch(RAW_CALL);
  });
  it('a utility balancing authority line carries no tool call either', () => {
    const t = noRtoReason({ iso: 'PACE', state: 'WY' });
    expect(t).toMatch(/^PACE is a utility balancing authority, not an RTO/);
    expect(t).not.toMatch(RAW_CALL);
  });
  it('with the state queue fact, the count and its date are said', () => {
    const t = noRtoReason({ iso: 'WECC', state: 'CO' }, { text: 'CO interconnection queue: 212 active generation requests (DC Hub refined queue, collected 2026-12-11).' });
    expect(t).toContain('212 active generation requests');
    expect(t).toContain('2026-12-11');
    expect(t).not.toMatch(RAW_CALL);
  });
});

describe('capacity_grid answer (Aurora on WECC): no evidence line names a tool or carries braces', () => {
  const canvas = { tool: 'site_selection_canvas', step: 1, status: 'executed', args: { capacity_mw: 100, max_months: 24 },
    result: { max_months_applied: true, citation: { retrieved_at: '2026-12-11T07:00:00Z' }, shortlist: [
      { market: 'North Kansas City', state: 'MO', iso: 'SPP', verdict: 'BUILD', slug: 'north-kansas-city' },
      { market: 'La Vista', state: 'NE', iso: 'SPP', verdict: 'BUILD', slug: 'la-vista' },
      { market: 'Aurora', state: 'CO', iso: 'WECC', verdict: 'BUILD', slug: 'aurora-co' },
    ] } };
  const queue = { tool: 'get_interconnection_queue', step: 2, status: 'executed', args: { iso: 'SPP' },
    result: { iso: 'SPP', queued_generation_gw: 185.5, collected_at: '2026-12-10T05:00:00Z' } };
  const a = buildCrossDomainAnswer({ intent: 'Where can I get 100 MW of data center capacity with power within 24 months, and what does the interconnection queue look like there?',
    intent_class: 'capacity_grid', requested_mw: 100, deadline_months: 24 }, [canvas, queue], null);
  it('the Aurora line is there and says WECC', () => {
    expect(a.evidence.some((e) => /Aurora/.test(e) && /WECC is a reliability region/.test(e))).toBe(true);
  });
  it('no evidence line contains get_ or braces', () => {
    for (const e of a.evidence) expect([e, RAW_CALL.test(e)]).toEqual([e, false]);
  });
});
