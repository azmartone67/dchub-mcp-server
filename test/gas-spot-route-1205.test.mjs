// Routing eval #15 (2026-12-05): "What's the natural gas spot price in Texas right now?"
// Opus 5.5 started at get_gas_intelligence every run and sometimes stopped there, answering
// with the national Henry Hub. The Texas hub spot (Houston Ship Channel) is only in
// get_gas_economics, so both short /mcp copies point a state/market spot ask there.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const wire = JSON.parse(readFileSync(new URL('../lib/wire-descriptions.json', import.meta.url), 'utf8'));

describe('a state gas spot-price ask routes to get_gas_economics', () => {
  it('get_gas_intelligence copy sends spot/hub price asks to get_gas_economics', () => {
    const t = wire.get_gas_intelligence.text;
    expect(t).toMatch(/only price is the national Henry Hub/);
    expect(t).toMatch(/spot or hub price in a state or market[^.]*call get_gas_economics/);
    expect(t).toMatch(/Do NOT use for electricity grid headroom \(use get_grid_intelligence\)/);
  });
  it('get_gas_economics copy claims the Texas spot question', () => {
    const t = wire.get_gas_economics.text;
    expect(t).toMatch(/Answers "what's the natural gas spot price in Texas\?"/);
    expect(t).toMatch(/regional hub spot/);
  });
});
