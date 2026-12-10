// held-site-answer-1209.test.mjs — Grok 2026-12-09 b3 item 10 follow-up.
// On plain /mcp, a keyless site screen of a street address whose site steps all came back held (and whose permitting
// step did not resolve) produced no intent_answer at all, so no matched_address, although the address was geocoded.
// heldSiteAnswer gives that run a siting answer naming the matched address, with no figure and no verdict.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { heldSiteAnswer } from '../lib/site-scope-guide.mjs';

const PLACE = { label: '21155 Smith Switch Rd, Ashburn, Virginia, 20147', lat: 39.02804, lon: -77.45518, basis: 'address' };
const HELD = [{ tool: 'analyze_site', status: 'gated_preview' }, { tool: 'get_composite_site_score', status: 'gated_preview' },
  { tool: 'get_disaster_risk', status: 'failed' }, { tool: 'get_permitting_intel', status: 'skipped_unresolved' }];

describe('a located address with held site steps still answers with the matched address', () => {
  it('names the matched address and the held steps, no verdict, no figure', () => {
    const ia = heldSiteAnswer(null, PLACE, HELD, {});
    expect(ia.kind).toBe('siting');
    expect(ia.matched_address).toBe(PLACE.label);
    expect(ia.headline).toContain(PLACE.label);
    expect(ia.headline).toContain('analyze_site, get_composite_site_score');
    expect(ia.verdict).toBe(null);
    expect(ia.headline).not.toMatch(/\b(BUILD|CAUTION|AVOID)\b|\d+\s*MW/);
    expect(ia.not_established.join(' ')).toMatch(/get_disaster_risk returned no result/);
  });
  it('a composed answer, no address, no held step, or the kill switch: unchanged', () => {
    const composed = { kind: 'siting', headline: 'x' };
    expect(heldSiteAnswer(composed, PLACE, HELD, {})).toBe(composed);
    expect(heldSiteAnswer(null, null, HELD, {})).toBe(null);
    expect(heldSiteAnswer(null, PLACE, [{ tool: 'analyze_site', status: 'executed' }], {})).toBe(null);
    expect(heldSiteAnswer(null, PLACE, HELD, { DCHUB_SITING_MATCHED_ADDRESS: '0' })).toBe(null);
  });
  it('execute_plan calls it only where answer blocks ride, after the composer', () => {
    const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    // Inside the `if (_blocksOn) {` branch, after the composer (structure pinned in test/plan-compose-once-1209).
    const i = src.indexOf('if (_blocksOn) {\n        _intentAnswer = _composeAnswer();');
    const j = src.indexOf('_intentAnswer = _heldSiteAnswer(null,');
    expect(i).toBeGreaterThan(0);
    expect(j).toBeGreaterThan(i);
    expect(src.slice(i, j)).toMatch(/if \(!_intentAnswer && _addrGeo && !_addrGeo\.miss\)/);
    expect(src.slice(i, j)).not.toMatch(/\n      \}/);   // still inside the branch
  });
});
