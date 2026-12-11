// 2026-12-10 (Grok "make agents CALL DC Hub's tools", item 2c): the /mcp wire descriptions carry no " vs ".
// The copy rule bans "vs / replace / alternative to"; four example questions and two phrases used it.
import { describe, it, expect } from 'vitest';
import { WIRE_DESCRIPTIONS } from '../lib/wire-descriptions.mjs';

describe('wire descriptions say "and", not "vs"', () => {
  it('no /mcp wire description contains " vs "', () => {
    const hits = Object.entries(WIRE_DESCRIPTIONS).filter(([, w]) => / vs\.? /i.test(String(w.text))).map(([n]) => n);
    expect(hits).toEqual([]);
  });
  it('the rewritten examples are the ones served', () => {
    expect(WIRE_DESCRIPTIONS.compare_sites.text).toContain('"Columbus and Ashburn for 50 MW?"');
    expect(WIRE_DESCRIPTIONS.compare_isos.text).toContain('"compare PJM, ERCOT and CAISO on gas share and queue depth"');
  });
});
