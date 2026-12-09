// Review of mcp!126 (lane -c, 5.95 price fan): the clamp Math.min(8, Math.max(maxSteps, 6 + pf)) cut a capacity_grid
// run's 11-step budget to 8 when the ask also fanned prices across states ("Compare Dallas and Phoenix power prices and
// time to power for 200 MW by 2028"), dropping the finalists' timeline reads. The room only raises the budget now.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { priceFanMaxSteps } from '../lib/price-fan-steps.mjs';

describe('price fan step room never lowers a larger budget', () => {
  it('capacity_grid with the power timeline keeps 11', () => {
    expect(priceFanMaxSteps(11, 1)).toBe(11);
    expect(priceFanMaxSteps(11, 3)).toBe(11);
  });
  it('a default 6-step run gains one step per further state, capped at 8', () => {
    expect(priceFanMaxSteps(6, 1)).toBe(7);
    expect(priceFanMaxSteps(6, 2)).toBe(8);
    expect(priceFanMaxSteps(6, 5)).toBe(8);
  });
  it('no price fan leaves the budget as it was', () => {
    expect(priceFanMaxSteps(11, 0)).toBe(11);
    expect(priceFanMaxSteps(6, 0)).toBe(6);
  });
  it('execute_plan uses the helper, not an inline clamp', () => {
    const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    expect(src).toMatch(/maxSteps = _priceFanMaxSteps\(maxSteps, _pf\)/);
    expect(src).not.toMatch(/Math\.min\(8, Math\.max\(maxSteps, 6 \+ _pf\)\)/);
  });
});
