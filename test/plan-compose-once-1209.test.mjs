// execute_plan composes its answer once on /mcp (review of lane 7792561e, Grok 12-09 b3 item 10).
// 7792561e put its held-site `if` between `if (_blocksOn) _intentAnswer = _composeAnswer();` and
// `else if (_composeOn) { c._reportAnswer = ... _composeAnswer() ... }`, so the else bound to the new `if`: every /mcp
// answer that was not a held street address composed twice and stored a report copy it never used. The held-site
// fallback belongs inside the _blocksOn branch; the report copy only where answer blocks do not ride.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');

describe('execute_plan answer composition', () => {
  const at = src.indexOf('let _intentAnswer = null;');
  const block = src.slice(at, src.indexOf('c._reportAnswer = {', at) + 200);
  it('the held-site fallback sits inside the _blocksOn branch and the report copy is its else', () => {
    expect(at).toBeGreaterThan(0);
    expect(block).toContain('_heldSiteAnswer(');
    // Code only (comments stripped): the `else if (_composeOn)` must close the `if (_blocksOn) {` block, nothing between.
    const code = block.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ');
    expect(code).toMatch(/if \(_blocksOn\) \{ _intentAnswer = _composeAnswer\(\); if \(!_intentAnswer && _addrGeo && !_addrGeo\.miss\) \{[^{}]*\} \} else if \(_composeOn\) \{/);
  });
});
