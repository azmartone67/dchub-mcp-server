// capacity-listings-ask-1201.test.mjs — a listings ask is a Capacity Source ask (head-to-head QA 2026-12-01, Q6):
// "Any 2 MW+ colocation listings in Northern New Jersey?" searched facilities and never read a listing.
import { describe, it, expect } from 'vitest';
import { capacityStepIntent } from '../lib/capacity-source-summary.mjs';

describe('a listings ask is a Capacity Source ask (Q6)', () => {
  it('"colocation listings" and "capacity listings" read source_capacity', () => {
    expect(capacityStepIntent('Any 2 MW+ colocation listings in Northern New Jersey?')).toBe(true);
    expect(capacityStepIntent('capacity listings in Dallas')).toBe(true);
  });
  it('a listings word with no capacity object, or an M&A ask, is not', () => {
    expect(capacityStepIntent('how many news listings today')).toBe(false);
    expect(capacityStepIntent('colocation listings M&A transactions')).toBe(false);
  });
});
