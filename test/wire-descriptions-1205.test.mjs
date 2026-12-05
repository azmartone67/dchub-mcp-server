// lib/wire-descriptions.mjs: hand-shortened /mcp wire copies. Each must be written from the CURRENT registered text.
import { describe, it, expect, beforeAll } from 'vitest';
import { _buildToolsListResult } from '../server.mjs';
import { WIRE_DESCRIPTIONS, descriptionHash, wireDescriptionFor } from '../lib/wire-descriptions.mjs';
import { slimTool } from '../lib/list-slim.mjs';
import { stripPlanSuffix, PLAN_SUFFIX } from '../lib/dchub-identity.mjs';

let REG;
beforeAll(async () => {
  REG = new Map((await _buildToolsListResult(null)).tools.map((t) => [t.name, t]));
});
const names = Object.keys(WIRE_DESCRIPTIONS);

describe('wire descriptions', () => {
  it('covers a real share of the catalog (control: the file is not empty)', () => {
    expect(names.length).toBeGreaterThanOrEqual(85);
  });
  it('every entry names a registered tool', () => {
    expect(names.filter((n) => !REG.has(n))).toEqual([]);
  });
  it('every entry was written from the current registered text (stale: rewrite the short copy, then refresh `of`)', () => {
    const stale = names.filter((n) => REG.has(n) && WIRE_DESCRIPTIONS[n].of !== descriptionHash(stripPlanSuffix(REG.get(n).description)));
    expect(stale).toEqual([]);
  });
  it('every short copy is shorter, keeps the lead, and carries no execute_plan suffix of its own', () => {
    for (const n of names) {
      const w = WIRE_DESCRIPTIONS[n].text;
      const reg = stripPlanSuffix(REG.get(n).description);
      expect(w.length, n).toBeLessThan(reg.length);
      expect(w.startsWith(reg.slice(0, 40)), `${n} keeps the registered opening`).toBe(true);
      expect(w.includes(PLAN_SUFFIX), n).toBe(false);
    }
  });
  it('the /mcp wire list serves the short copy, suffix kept last', () => {
    for (const n of names) {
      const out = slimTool({ ...REG.get(n) }).description;
      expect(out.startsWith(WIRE_DESCRIPTIONS[n].text.slice(0, 60)), n).toBe(true);
      if (REG.get(n).description.trimEnd().endsWith(PLAN_SUFFIX)) expect(out.endsWith(PLAN_SUFFIX), n).toBe(true);
    }
  });
  it('the key-tool rename on /mcp (claim_free_key -> get_api_key) still serves the copy; other edits do not', () => {
    const keyed = names.filter((n) => /\bclaim_free_key\b/.test(stripPlanSuffix(REG.get(n).description)));
    expect(keyed.length).toBeGreaterThan(0);                       // control: the case exists
    for (const n of keyed) {
      const body = stripPlanSuffix(REG.get(n).description);
      expect(wireDescriptionFor(n, body.replace(/\bclaim_free_key\b/g, 'get_api_key')), n).toBe(WIRE_DESCRIPTIONS[n].text);
      expect(wireDescriptionFor(n, body.replace(/\bclaim_free_key\b/g, 'get_some_key')), n).toBeNull();
    }
  });
  it('a registered text that changed falls back to itself, never the stale short copy', () => {
    const n = names[0];
    expect(wireDescriptionFor(n, 'some other registered text')).toBeNull();
    const t = { ...REG.get(n), description: 'Use this when something else entirely. ' + PLAN_SUFFIX };
    expect(slimTool(t).description.startsWith('Use this when something else entirely.')).toBe(true);
  });
});
