// plan-step-timeout-helpers-1128.test.mjs: the pure helpers behind planner 5.67's timed-out-step handling
// (Brain paste 2026-11-28, item B). The end-to-end cases are in plan-step-timeout-continue-1128.test.mjs.
import { describe, it, expect } from 'vitest';
import { _planTimedOutDependency, _planTimedOutLead, _planTimedOutNote, _planTimeoutRetryOn, PLANNER_VERSION } from '../server.mjs';

describe('pure helpers', () => {
  it('the scoreboard retry is off unless DCHUB_PLAN_TIMEOUT_RETRY is set on', () => {
    expect(_planTimeoutRetryOn({})).toBe(false);
    expect(_planTimeoutRetryOn({ DCHUB_PLAN_TIMEOUT_RETRY: '0' })).toBe(false);
    expect(_planTimeoutRetryOn({ DCHUB_PLAN_TIMEOUT_RETRY: 'on' })).toBe(true);
    expect(_planTimeoutRetryOn({ DCHUB_PLAN_TIMEOUT_RETRY: '1' })).toBe(true);
  });
  it('planner version is 5.64', () => { expect(PLANNER_VERSION).toBe('5.67'); });
  it('finds a timed-out dependency, and a later retry that answered clears it', () => {
    const s = { step: 2, tool: 'get_grid_intelligence', depends_on: [1] };
    expect(_planTimedOutDependency(s, [{ step: 1, tool: 'get_grid_scoreboard', status: 'timed_out', ms: 5005 }]))
      .toMatchObject({ step: 1, ms: 5005 });
    expect(_planTimedOutDependency(s, [{ step: 1, status: 'timed_out' }, { step: 1, status: 'executed' }])).toBe(null);
    expect(_planTimedOutDependency({ step: 2, depends_on: [] }, [{ step: 1, status: 'timed_out' }])).toBe(null);
    expect(_planTimedOutDependency(s, [{ step: 1, status: 'executed' }])).toBe(null);
  });
  it('the note and the lead name the step, its tool and its time', () => {
    expect(_planTimedOutNote({ step: 1, tool: 'get_grid_scoreboard', ms: 5005 }, 'iso'))
      .toMatch(/^step 1 \(get_grid_scoreboard\) timed out after 5,005 ms, so it produced no <iso>/);
    expect(_planTimedOutLead([{ step: 1, tool: 'get_grid_scoreboard', status: 'timed_out', ms: 5005 },
      { step: 2, tool: 'x', status: 'skipped_unresolved' }])).toMatch(/^TIMED OUT: step 1 \(get_grid_scoreboard, 5,005 ms\) timed out/);
    expect(_planTimedOutLead([{ step: 1, status: 'executed' }])).toBe(null);
  });
});

