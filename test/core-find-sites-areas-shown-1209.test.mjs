// Grok QA 2026-12-08 (section C of the 12-09 batch): /mcp/core find_sites said "areas shown 3" while the
// response carried one row, because fitToBudget capped the list after the count was taken.
import { describe, it, expect } from 'vitest';
import * as C from '../lib/core-profile.mjs';

const asResult = (p) => ({ content: [{ type: 'text', text: JSON.stringify(p) }], structuredContent: p });
const deps = (payload) => ({
  delegate: async () => asResult(payload),
  async siteHeadline() { return { ok: false }; },
  async resolveLocation() { return { ok: false }; },
});
const run = async (args, payload) => {
  const out = await C.CORE_TOOLS.find((t) => t.name === 'find_sites').run(args, deps(payload));
  return out.structuredContent || out;
};
const pad = 'x'.repeat(1150);
const big = (i) => ({ lat: 30 + i, lon: -95, anchor: { kv_band: '345-499 kV' }, a: pad, b: pad, c: pad, d: pad, e: pad });

describe('/mcp/core find_sites areas_shown', () => {
  it('counts the rows the response carries after the size cap', async () => {
    const env = await run({ state: 'TX' }, { anchors_considered: 10, candidates: [big(0), big(1), big(2)] });
    expect(env.truncated).toBeTruthy();
    const kept = env.sections[0].data.candidates.length;
    expect(kept).toBeLessThan(3);
    expect(env.headline.areas_shown).toBe(kept);
    expect(env.summary).toContain('areas shown ' + kept);
    expect(env.summary).not.toContain('areas shown 3');
  });

  it('keeps the count when nothing is capped', async () => {
    const rows = [0, 1, 2].map((i) => ({ lat: 30 + i, lon: -95 }));
    const env = await run({ state: 'TX' }, { anchors_considered: 10, candidates: rows });
    expect(env.truncated).toBeFalsy();
    expect(env.summary).toContain('areas shown 3');
  });
});
