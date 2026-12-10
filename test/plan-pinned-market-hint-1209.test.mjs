// Brain 2026-12-09: with market= pinned, capacity_search's DCPI step showed the
// "<the market named in the intent, e.g. dallas>" placeholder in plan_query's recommended_sequence.
import { describe, it, expect } from 'vitest';
import { _planQuery, _planOneMarketHint } from '../server.mjs';

const dcpi = (sc) => sc.recommended_sequence.find((s) => s.tool === 'get_market_dcpi_rank');

describe('a pinned market fills the DCPI step hint', () => {
  it('capacity_search with market=northern-virginia names it', () => {
    const sc = _planQuery('how soon can a 100 MW load get power in Northern Virginia', { market: 'northern-virginia', iso: 'PJM', capacity_mw: 100 });
    expect(sc.intent_class).toBe('capacity_search');
    expect(dcpi(sc).args_hint).toEqual({ market_slug: 'northern-virginia' });
  });
  it('a market from the text alone keeps the placeholder execution fills', () => {
    const sc = _planQuery('how soon can a 100 MW load get power in Northern Virginia', { capacity_mw: 100 });
    expect(dcpi(sc).args_hint.market_slug).toMatch(/^<the market named in the intent/);
  });
  it('helper: only a caller-pinned slug is used', () => {
    expect(_planOneMarketHint({ __outlook: { slug: 'dallas', basis: 'caller' } }, 'x')).toBe('dallas');
    expect(_planOneMarketHint({ __outlook: { slug: 'dallas', basis: 'dcpi_index' } }, 'x')).toBe('<the market named in the intent, e.g. x>');
    expect(_planOneMarketHint({ __outlook: { slug: '<bad>', basis: 'caller' } }, 'x')).toBe('<the market named in the intent, e.g. x>');
    expect(_planOneMarketHint({}, 'columbus')).toBe('<the market named in the intent, e.g. columbus>');
  });
});
