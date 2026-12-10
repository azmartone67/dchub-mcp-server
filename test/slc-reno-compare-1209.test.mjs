// slc-reno-compare-1209.test.mjs — Grok 2026-12-09 (SLC vs Reno: power, queue, fiber).
// "Compare Salt Lake City vs Reno ..." is a market_comparison of two named markets, but the one-place cross-domain
// composer answered first: its headline was "NV (WECC). Data centers: ..." with Salt Lake City and the comparison gone,
// and the DCPI verdicts only in fact_header. A comparison of two or more named markets now leads with each market's line.
// Fixture: the real keyless executed[] of that plan (local server against the production backend, 2026-12-09).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';

const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/slc-reno-compare-1209.json', import.meta.url), 'utf8'));
const fullByEntry = new Map(FX.executed.map((e) => [e, e.result]));

describe('a two-market comparison names both markets with their verdicts', () => {
  it('the comparison answer leads with Salt Lake City and Reno, each with its DCPI verdict', () => {
    const ia = buildIntentAnswer({ intent: FX.intent, intent_class: FX.intent_class, comparison_fallback: true, keyless: true,
      named_markets: FX.named_markets }, FX.executed, fullByEntry);
    expect(ia).toBeTruthy();
    expect(ia.headline).toMatch(/Salt Lake City: DCPI (BUILD|CAUTION|AVOID)/);
    expect(ia.headline).toMatch(/Reno: DCPI (BUILD|CAUTION|AVOID)/);
    expect(ia.headline).not.toMatch(/^NV \(WECC\)/);
  });
  it('the one-place answer gives way only when it drops a named market', async () => {
    const { _comparisonDropsMarket } = await import('../server.mjs');
    const nv = { headline: 'NV (WECC). Data centers: 60 facilities tracked ... Power: no figure this caller can read came back.' };
    expect(_comparisonDropsMarket('market_comparison', ['salt-lake-city', 'reno'], nv)).toBe(true);
    // x03 (lane 1209-c): a cross-domain answer that names both markets stands.
    const both = { headline: 'Dallas: 246 facilities ...; Phoenix: 120 facilities ... Power: ERCOT ...; AZ retail 9.1 c/kWh.' };
    expect(_comparisonDropsMarket('market_comparison', ['dallas', 'phoenix'], both)).toBe(false);
    expect(_comparisonDropsMarket('market_outlook', ['salt-lake-city', 'reno'], nv)).toBe(false);
    expect(_comparisonDropsMarket('market_comparison', ['reno'], nv)).toBe(false);
  });
});
