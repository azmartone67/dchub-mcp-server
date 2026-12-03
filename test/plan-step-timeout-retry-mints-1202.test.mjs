// plan-step-timeout-retry-mints-1202.test.mjs: planner 5.67, the scoreboard retry that finds the rows.
//
// Split out of plan-step-timeout-continue-1128.test.mjs on 2026-12-02. There it was the third test, and it needed the
// build the FIRST test started (feeds at 20 s) to still be running when it began. On a busy CI runner the first two
// tests took 19.3 s, the build landed early, and step 1 read `executed` instead of `timed_out` (mcp!22, smoke 1/3).
// Here the build starts with this test's own first read, so how long other tests take cannot change the result.
// Real server.mjs on loopback, stub backend, network fenced.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
// The pure helpers are tested in plan-step-timeout-helpers-1128.test.mjs: importing server.mjs here, before the
// harness's stub routes exist, would warm the scoreboard cache and the step could never time out.

const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.41' };
const INTENT = 'which US grid has the most headroom for a 300 MW data center';
let H, fence;
// The build's slowest feed answers after 4 s: later than the first read's 1.5 s cap, so that read always times out, and
// well inside the retry's 12 s, so the retry (which joins the same in-flight build) finds the rows.
const FEED_DELAY_MS = 4000;
const sc = (r) => r.msg.result.structuredContent || JSON.parse(r.msg.result.content[0].text);
const steps = (o) => JSON.stringify(o.executed.map((e) => [e.step, e.tool, e.status, e.args, e.ms, e.timed_out_dependency || null]));
const prevCap = process.env.DCHUB_PLAN_SCOREBOARD_MS;
const prevRetry = process.env.DCHUB_PLAN_TIMEOUT_RETRY;

beforeAll(async () => {
  process.env.DCHUB_PLAN_SCOREBOARD_MS = '1500';
  fence = fenceNetwork();
  H = await startHarness({ extraRoutes: async (p) => {
    // The grid feeds the scoreboard fans out to.
    if (['/api/v1/iso/', '/api/v1/grid/extended/', '/api/v1/grid/intelligence/', '/api/v1/dcpi/iso-comparison', '/api/v1/interconnection-queue/snapshot'].some((x) => p.startsWith(x))) {
      await new Promise((r) => setTimeout(r, FEED_DELAY_MS));
      return undefined;
    }
    return undefined;
  } });
}, 240_000);
afterAll(async () => {
  if (H) await H.stop();
  if (fence) fence.restore();
  if (prevCap === undefined) delete process.env.DCHUB_PLAN_SCOREBOARD_MS; else process.env.DCHUB_PLAN_SCOREBOARD_MS = prevCap;
  if (prevRetry === undefined) delete process.env.DCHUB_PLAN_TIMEOUT_RETRY; else process.env.DCHUB_PLAN_TIMEOUT_RETRY = prevRetry;
}, 60_000);

describe('execute_plan retries a timed-out scoreboard step (real server.mjs)', () => {
  afterEach(() => { delete process.env.DCHUB_PLAN_TIMEOUT_RETRY; });

  it('retry on: a forced timeout on step 1 still yields a lead from the later steps (the retry mints the ISO)', async () => {
    process.env.DCHUB_PLAN_TIMEOUT_RETRY = '1';
    // The read (1.5 s cap) times out; the build it started lands inside the retry window.
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: INTENT }, PRO));
    const sb = o.executed.filter((e) => e.tool === 'get_grid_scoreboard');
    expect(sb[0].status, steps(o)).toBe('timed_out');
    expect(sb.some((e) => e.retried_after_timeout && e.status === 'executed'), steps(o)).toBe(true);
    expect(o.executed.filter((e) => e.step > 1 && ['executed', 'gated_preview'].includes(e.status)).length, steps(o)).toBeGreaterThan(0);
    expect(String(o.answer_guide || ''), steps(o)).not.toMatch(/NO DATA|TIMED OUT/);
    expect(fence.foreign).toEqual([]);
  }, 120_000);
});
