// Grok 2026-12-10 (prose agent, verified live): keyless Dallas / Texas siting answers had an EMPTY headline. The lead
// "Siting read for 100 MW, Dallas: no BUILD/CAUTION/AVOID verdict was produced." names a held market beside the verdict
// words, so the keyless hold scrub dropped it and block 0 opened with the Source line alone. The slash-joined option
// list names no verdict; a real held verdict is still removed.
import { describe, it, expect } from 'vitest';
import { scrubText } from '../lib/dcpi-hold-verdicts.mjs';

describe('keyless hold scrub keeps a line that says no verdict was produced', () => {
  it('Dallas siting headline survives', () => {
    const t = 'Siting read for 100 MW, Dallas: no BUILD/CAUTION/AVOID verdict was produced.';
    expect(scrubText(t)).toBe(t);
  });
  it('Texas (ERCOT) headline survives', () => {
    const t = 'Siting read for 50 MW, Texas (ERCOT): no BUILD/CAUTION/AVOID verdict was produced.';
    expect(scrubText(t)).toBe(t);
  });
  it('a held market verdict is still removed', () => {
    expect(scrubText('Dallas: DCPI CAUTION (47.1).')).not.toMatch(/CAUTION|47\.1/);
  });
  it('a verdict word beside the option list still counts', () => {
    expect(scrubText('Dallas could be BUILD/CAUTION/AVOID; it is AVOID.')).not.toMatch(/it is AVOID/);
  });
});
