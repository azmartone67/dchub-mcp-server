// bench-routing-1129.test.mjs — QA answer bench 2026-11-29, check `routing` on x01: a deadline on getting power is the
// grid side of a capacity question, so it is the DCPI-ranked capacity + grid shortlist, not a one-rate `price` read.
import { describe, it, expect } from 'vitest';
import { capacityGridAsk } from '../lib/cross-domain-answer.mjs';

const X01 = 'Where in the US can I get 50 MW of data center capacity powered within 24 months, and what will power cost?';

describe('capacityGridAsk: a deadline on power is the grid side', () => {
  it('x01 ("powered within 24 months") is a capacity + grid ask', () => {
    expect(capacityGridAsk(X01, { mw: 50 })).toBe(true);
  });
  it.each([
    'Where can I get 20 MW of colocation capacity with time to power under 18 months?',
    'Where can I find 40 MW of capacity energized by 2028?',
    'Which markets have 30 MW of capacity powered in 2 years?',
  ])('%s', (q) => { expect(capacityGridAsk(q, { mw: Number(q.match(/(\d+) MW/)[1]) })).toBe(true); });
  it('the same capacity ask with no deadline and no grid noun is still not one', () => {
    expect(capacityGridAsk('Where in the US can I get 50 MW of data center capacity, and what will power cost?', { mw: 50 })).toBe(false);
  });
  it('"powered" alone (no deadline) does not count', () => {
    expect(capacityGridAsk('Where can I get 50 MW of capacity powered by solar?', { mw: 50 })).toBe(false);
  });
  it('a named state is still place-bound', () => {
    expect(capacityGridAsk(X01, { mw: 50, state: 'TX' })).toBe(false);
  });
});
