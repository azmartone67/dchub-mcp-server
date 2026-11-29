// tool-job-titles.test.mjs: Grok -> Brain 2026-11-29 (list-to-call conversion, item 1).
// Pins, against the real server's tools/list:
//   1. on /mcp, the eleven tools carry the job titles of lib/tool-job-titles.mjs and ten of them open with the
//      rewritten "Use this when someone ..." lead (execute_plan keeps its owner-pinned 2026-11-24 opening);
//   2. the directory profiles (/mcp/claude, /mcp/muse, /mcp/chatgpt) keep the titles they had before this change;
//   3. no title or lead carries a plan name, a price or a count.
// Reverting a lead or a title fails (1); letting a job title leak onto a frozen profile fails (2).
// Hard-gate qualified: loopback only, no disk writes.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';
import { JOB_TITLES, DIRECTORY_FROZEN_TITLES } from '../lib/tool-job-titles.mjs';

const LEADS = {
  analyze_site: 'Use this when someone asks whether a specific site or coordinate works for a data center. Pass lat/lon (or a market name for a market-level read).',
  get_interconnection_queue: 'Use this when someone asks how congested a grid interconnection queue is, how much data-center load is waiting, or for a queue split by fuel. Covers US ISOs; ERCOT includes the large-load (data center) queue.',
  get_grid_intelligence: "Use this when someone asks about grid capacity, power availability, headroom or time-to-power in a US ISO (PJM, ERCOT, CAISO, MISO, SPP, NYISO, ISO-NE) or a market's grid. For live demand or fuel mix on one grid, use get_grid_data; for a price, use get_energy_prices.",
  get_energy_prices: 'Use this when someone asks what electricity or natural gas costs for a data center in a US ISO or state',
  rank_markets: 'Use this when someone asks which data center markets are best, or where a data center can get grid power',
  get_market_intel: 'Use this when someone asks about one data-center market (supply, operators, pipeline, pricing context):',
  get_pipeline: 'Use this when someone asks what data centers are being built, announced or permitted in a market or by an operator.',
  get_fiber_intel: 'Use this when someone asks about fiber routes, carriers or connectivity for a market, including long-haul, metro, dark fiber or internet exchange (IX) routes.',
  compare_sites: 'Use this when someone has two to four candidate data center sites and asks which is best.',
  get_grid_data: 'Use this when someone asks for live electricity demand or fuel mix on one grid:',
};
const EXECUTE_PLAN_OPENING = 'Start here for any data center or energy question.';
const COMMERCIAL = /\$\s?\d|\b(pro|starter|enterprise|premium|business)\b|per month|\/mo\b|\b\d{1,3}(,\d{3})+\b/i;

let H, fence;
const LISTS = {};
beforeAll(async () => {
  fence = fenceNetwork(); H = await startHarness();
  for (const p of ['/mcp', '/mcp/claude', '/mcp/muse', '/mcp/chatgpt']) LISTS[p] = (await H.list(p)).msg.result.tools;
}, 120000);
afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); });

const tool = (p, n) => LISTS[p].find((t) => t.name === n);

describe('/mcp: job titles and leads', () => {
  it('names the same eleven tools in both maps', () => {
    expect(Object.keys(JOB_TITLES).sort()).toEqual(Object.keys(DIRECTORY_FROZEN_TITLES).sort());
    expect(Object.keys(JOB_TITLES)).toHaveLength(11);
    expect(Object.keys(LEADS).sort()).toEqual(Object.keys(JOB_TITLES).filter((n) => n !== 'execute_plan').sort());
  });
  for (const [name, title] of Object.entries(JOB_TITLES)) {
    it(`${name}: title "${title}" on /mcp`, () => {
      const t = tool('/mcp', name);
      expect(t, `${name} missing from /mcp`).toBeTruthy();
      expect(t.title).toBe(title);
      // /mcp drops annotations.title from the wire (as on origin/main); where one is served it must agree.
      if (t.annotations && 'title' in t.annotations) expect(t.annotations.title).toBe(title);
      expect(title).not.toMatch(COMMERCIAL);
    });
  }
  for (const [name, lead] of Object.entries(LEADS)) {
    it(`${name}: opens with its rewritten lead`, () => {
      expect(tool('/mcp', name).description.startsWith(lead), tool('/mcp', name).description.slice(0, 200)).toBe(true);
      expect(lead).not.toMatch(COMMERCIAL);
    });
  }
  it('execute_plan keeps the owner-pinned opening (2026-11-24)', () => {
    expect(tool('/mcp', 'execute_plan').description.startsWith(EXECUTE_PLAN_OPENING)).toBe(true);
  });
});

describe('frozen directory profiles keep their titles', () => {
  for (const p of ['/mcp/claude', '/mcp/muse', '/mcp/chatgpt']) {
    it(`${p}: every listed tool of the eleven keeps its pre-2026-11-29 title`, () => {
      let seen = 0;
      for (const [name, title] of Object.entries(DIRECTORY_FROZEN_TITLES)) {
        const t = tool(p, name);
        if (!t) continue;
        seen += 1;
        expect(t.title, `${p} ${name}`).toBe(title);
        expect(t.annotations.title, `${p} ${name}`).toBe(title);
        expect(t.description.startsWith('Use this when someone '), `${p} ${name} took the /mcp lead`).toBe(false);
      }
      expect(seen).toBeGreaterThan(5);
    });
  }
});
