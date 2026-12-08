// Grok QA 2026-12-08: keyless analyze_site at 40.51,-79.20 pinned Pittsburgh's AVOID on a point 68 km away
// without saying the point is outside the market. The sentence comes from the backend's proximity label, no digit.
import { describe, it, expect } from 'vitest';
import { marketVerdictFromSiteScore, withSiteScoreMarket, verdictContext } from '../lib/site-verdict.mjs';

const body = (proximity) => ({ market_verdict: { market: 'Pittsburgh', slug: 'pittsburgh', verdict: 'AVOID',
  as_of: '2026-12-08', proximity, distance_km: null, _distance_km_withheld: true } });

describe('site proximity sentence', () => {
  it('says a far point is outside the market, with no digit beyond the date', () => {
    const t = verdictContext(marketVerdictFromSiteScore(body('nearby_market')));
    expect(t).toContain('This point is outside the Pittsburgh market, well away from its centre');
    expect(t).toContain('caps the overall site read at "Challenging site"');
    expect(t.replace(/\d{4}-\d{2}-\d{2}/g, '')).not.toMatch(/\d/);
  });
  it('says the edge for market_edge and nothing for in_market or no label', () => {
    expect(verdictContext(marketVerdictFromSiteScore(body('market_edge')))).toContain('at the edge of the Pittsburgh market');
    for (const p of ['in_market', undefined, 'bogus'])
      expect(verdictContext(marketVerdictFromSiteScore(body(p)))).not.toMatch(/This point is/);
  });
  it('carries the label onto a location-named block for the same market', () => {
    const cur = { market: 'Pittsburgh', slug: 'pittsburgh', verdict: 'AVOID', composite_score: 30, as_of: '2026-12-08' };
    expect(withSiteScoreMarket(cur, body('nearby_market')).proximity).toBe('nearby_market');
  });
});
