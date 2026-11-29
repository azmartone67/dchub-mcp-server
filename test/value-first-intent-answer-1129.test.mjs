// A keyless plan whose own builder answered the ask leads with that answer, not the ISO's generic fact_header figure
// (live 2026-11-29: "PJM interconnection queue by fuel" led with "Generation queue 373.2 GW"; the fuel split sat lower).
import { describe, it, expect } from 'vitest';
import * as VF from '../lib/wall-value-first.mjs';

const FH = 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-11-29\nENTITY: PJM (ISO)\nSUMMARY: Generation queue 373.2 GW (get_interconnection_queue, collected 2026-11-29)';
const FUEL = 'PJM active interconnection queue by fuel, in requests (PJM queue file, as of 2026-11-29): Solar 446, Storage 351, '
  + 'Natural Gas 169; 1,170 requests in all. The MW per fuel is withheld at this access level.';

describe('value-first lead: a specific intent answer leads', () => {
  it('queue_by_fuel headline is the lead line, dated by its own as_of', () => {
    const h = VF.headlineOf({ fact_header: FH, intent_answer: { kind: 'queue_by_fuel', headline: FUEL } });
    expect(h).toEqual({ text: FUEL.replace(/\.$/, ''), when: 'as of 2026-11-29' });
    const lines = VF.valueFirstLines({ headline: h, fields: ['mw_by_fuel_mw'], link: 'https://dchub.cloud/u/x' });
    expect(lines[0].startsWith('PJM active interconnection queue by fuel, in requests')).toBe(true);
    expect(lines[0]).not.toMatch(/Generation queue 373\.2 GW/);
    expect(lines.length).toBeLessThanOrEqual(VF.VALUE_FIRST_MAX_LINES);
  });
  it('a generic plan (no kind, empty headline, or an undated headline) keeps the fact_header lead', () => {
    for (const ia of [undefined, { headline: FUEL }, { kind: 'queue_by_fuel', headline: '' },
      { kind: 'queue_by_fuel', headline: 'PJM queue by fuel: Solar 446.' }]) {
      const h = VF.headlineOf({ fact_header: FH, intent_answer: ia });
      expect(h && h.text, JSON.stringify(ia)).toMatch(/^Generation queue 373\.2 GW/);
    }
  });
});
