// plan-step-timeout-continue-1128.test.mjs: planner 5.67 (Brain paste 2026-11-28, item B).
//
// The anchor "which ISO has the shortest time-to-power right now" returned NO DATA once: get_grid_scoreboard timed
// out at 5,005 ms, and both later steps (grid intelligence and the queue for "the ISO chosen from the step-1
// scoreboard") were skipped because nothing minted that ISO. Now:
//   * a slow first scoreboard read gets ONE retry with the plan's remaining time; its rows mint the ISO and the later
//     steps run, so the answer leads from them (not NO DATA);
//   * when the retry times out too, every blocked step names the step that timed out (timed_out_dependency), and the
//     answer guide leads TIMED OUT with that step, never NO DATA.
// Real server.mjs on loopback, stub backend, network fenced.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';
// The pure helpers are tested in plan-step-timeout-helpers-1128.test.mjs: importing server.mjs here, before the
// harness's stub routes exist, would warm the scoreboard cache and the step could never time out.

const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.41' };
const INTENT = 'which US grid has the most headroom for a 300 MW data center';
let H, fence;
// Every scoreboard read waits on ONE in-flight build (single-flight). The feeds answer after 20 s, so the build that
// the first test starts outlives the first two tests (each read and each retry times out), and finishes inside the
// third test's retry window: that retry finds the rows and mints the ISO.
const FEED_DELAY_MS = 20000;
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

describe('execute_plan when the scoreboard step times out (real server.mjs)', () => {
  afterEach(() => { delete process.env.DCHUB_PLAN_TIMEOUT_RETRY; });

  it('retry off (the default): no retry, every blocked step names step 1, and the guide leads TIMED OUT, never NO DATA', async () => {
    const t0 = Date.now();
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: INTENT }, PRO));
    expect(o.planner_version).toBe('5.67');
    expect(o.executed.filter((e) => e.tool === 'get_grid_scoreboard').length, steps(o)).toBe(1);
    expect(o.executed[0].status, steps(o)).toBe('timed_out');
    const blocked = o.executed.filter((e) => e.status === 'skipped_unresolved');
    expect(blocked.length, steps(o)).toBeGreaterThan(0);
    for (const b of blocked) {
      expect(b.timed_out_dependency, steps(o)).toMatchObject({ step: 1, tool: 'get_grid_scoreboard' });
      expect(b.note, steps(o)).toMatch(/^step 1 \(get_grid_scoreboard\) timed out after/);
    }
    expect(String(o.answer_guide || ''), steps(o)).toMatch(/^TIMED OUT: step 1 \(get_grid_scoreboard/);
    expect(String(o.answer_guide || ''), steps(o)).not.toMatch(/NO DATA/);
    expect(Date.now() - t0, steps(o)).toBeLessThan(8000);   // D1 holds: the plan does not wait for the slow feed
  }, 120_000);

  it('retry on, and the retry times out too: the blocked steps and the guide still name step 1', async () => {
    process.env.DCHUB_PLAN_TIMEOUT_RETRY = '1';
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: INTENT }, PRO));
    const sb = o.executed.filter((e) => e.tool === 'get_grid_scoreboard');
    expect(sb.length, steps(o)).toBe(2);
    expect(sb.every((e) => e.status === 'timed_out'), steps(o)).toBe(true);
    for (const b of o.executed.filter((e) => e.status === 'skipped_unresolved')) {
      expect(b.timed_out_dependency, steps(o)).toMatchObject({ step: 1 });
    }
    expect(String(o.answer_guide || ''), steps(o)).toMatch(/^TIMED OUT: step 1 \(get_grid_scoreboard/);
  }, 120_000);
  it('retry on: a forced timeout on step 1 still yields a lead from the later steps (the retry mints the ISO)', async () => {
    process.env.DCHUB_PLAN_TIMEOUT_RETRY = '1';
    // The read (1.5 s cap) times out; the build started in the first test lands inside the retry window.
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: INTENT }, PRO));
    const sb = o.executed.filter((e) => e.tool === 'get_grid_scoreboard');
    expect(sb[0].status, steps(o)).toBe('timed_out');
    expect(sb.some((e) => e.retried_after_timeout && e.status === 'executed'), steps(o)).toBe(true);
    expect(o.executed.filter((e) => e.step > 1 && ['executed', 'gated_preview'].includes(e.status)).length, steps(o)).toBeGreaterThan(0);
    expect(String(o.answer_guide || ''), steps(o)).not.toMatch(/NO DATA|TIMED OUT/);
    expect(fence.foreign).toEqual([]);
  }, 120_000);

});
