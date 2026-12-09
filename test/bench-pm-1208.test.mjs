// Grok MCP benchmark re-run 2026-12-08 PM: 3c (band stated, months held) and 5b (fiber carrier re-check date).
import { describe, it, expect } from 'vitest';
import { withheldFieldLabel, withheldLine } from '../lib/withheld-copy.mjs';

describe('3c: the withheld noun is the months, not the band the headline states', () => {
  it('every TTP field and the older spaced label read "time to power in months"', () => {
    for (const f of ['time_to_power_months', 'estimated_ttp_months', 'ttp_months', 'time to power', 'time to power in months']) {
      expect(withheldFieldLabel(f)).toBe('time to power in months');
    }
    expect(withheldLine(['time_to_power_months'])).toBe('Withheld here: time to power in months.');
    expect(withheldLine(['time_to_power_months'])).not.toMatch(/time to power\./);
  });
});

import { buildFiberAnswer } from '../lib/fiber-answer.mjs';
describe('5b: be!300 last_verified is said as the carrier re-check date', () => {
  const metro = (baseline) => ({ market: 'Atlanta', success: true, baseline,
    summary: { market: 'Atlanta', state: 'GA', total_carriers: 3, total_route_miles: 900, key_carrier_hotels: ['Hotel A'] },
    carriers: [{ carrier: 'C1', route_miles_approx: 300 }] });
  const run = (b) => buildFiberAnswer({ intent: 'Which carriers have dark fiber in Atlanta?', intent_class: 'fiber' },
    [{ step: 1, tool: 'get_metro_fiber', args: { market: 'atlanta' }, status: 'executed', result: metro(b) }], null);
  const text = (a) => [a.headline, ...(a.evidence || [])].join(' ');
  it('live Atlanta shape (as_of 2026-03-17, last_verified 2026-11-26, no ownership_checked)', () => {
    const t = text(run({ as_of: '2026-03-17', as_of_kind: 'seed_date', last_verified: '2026-11-26' }));
    expect(t).toContain('curated metro baseline as of 2026-03-17 (carrier ownership and build status re-checked 2026-11-26), not a live feed');
  });
  it('ownership_checked still wins when both are sent', () => {
    const t = text(run({ as_of: '2026-03-17', ownership_checked: '2026-11-20', last_verified: '2026-11-26' }));
    expect(t).toContain('re-checked 2026-11-20');
  });
});
