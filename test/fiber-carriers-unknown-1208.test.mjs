// fiber-carriers-unknown-1208.test.mjs — Grok h2h 2026-12-08 item 6: "Compare Equinix DA11 and Digital Realty
// Richardson" said "0 fiber carriers on record" for both. A record with no PeeringDB carrier link serves
// fiber_carrier_count 0 + "connectivity not yet linked": that is unknown, and is said so, never as a 0 count.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { coloSignals } from '../lib/colocation-plan.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const Q = 'Compare Equinix DA11 and Digital Realty Richardson for a colocation deployment';

function answer(daCount, dfwCount) {
  const cs = coloSignals(Q, {});
  return buildColocationAnswer({ intent: Q, intent_class: 'colocation', metro: cs.metro, metros: [], pair: cs.pair }, [
    ex(1, 'search_facilities', { query: cs.pair.a }, { data: [{ slug: 'equinix-da11', name: 'Equinix DA11 Dallas', as_of: '2026-12-08' }] }),
    ex(2, 'search_facilities', { query: cs.pair.b }, { data: [{ slug: 'dlr-dfw18', name: 'Digital Realty DFW18 Richardson', as_of: '2026-12-08' }] }),
    ex(3, 'get_facility', { slug: 'equinix-da11' }, { data: { name: 'Equinix DA11 Dallas', provider: 'Equinix', city: 'Irving', state: 'TX', fiber_carrier_count: daCount } }),
    ex(4, 'get_facility', { slug: 'dlr-dfw18' }, { data: { name: 'Digital Realty DFW18 Richardson', provider: 'Digital Realty', city: 'Richardson', state: 'TX', fiber_carrier_count: dfwCount } }),
  ], null);
}
const allText = (a) => JSON.stringify(a);

describe('a zero carrier count is unknown, not 0', () => {
  it('pair asked in Grok\'s words resolves to both sides', () => {
    const cs = coloSignals(Q, {});
    expect(cs.pair).toBeTruthy();
  });
  it('0 is never said as "0 fiber carriers on record"', () => {
    const a = answer(0, 0);
    expect(allText(a)).not.toMatch(/\b0 fiber carriers on record/);
    expect(a.headline).toContain('fiber carriers not yet linked on the DC Hub record (unknown, not zero)');
    expect(a.not_established.join(' ')).toContain('fiber carrier count');
  });
  it('a linked count is still said as a count', () => {
    const a = answer(55, 9);
    expect(a.headline).toContain('55 fiber carriers on record');
    expect(a.headline).toContain('9 fiber carriers on record');
    expect(a.headline).not.toContain('not yet linked');
  });
});
