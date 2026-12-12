// 2026-12-11: /api/v1/canon/phrases states the live market count in `markets` and the floor in `markets_floor`.
// The committed snapshot keeps the floor, so the daily refresh must not refuse the body or store an exact count.
import { describe, it, expect } from 'vitest';
import { marketsAsFloor, phrasesForSnapshot } from '../scripts/refresh-canon-phrases.mjs';
import { usableCanon } from '../scripts/ecosystem-sync.mjs';

const PREV = { tools: 92, facilities: '24,900+', deals: '700+', markets: '300+', countries: '170+', substations: '121,000+' };
const LIVE = { ok: true, source: 'resolve_public_floors (live)', ...PREV, markets: '333', markets_floor: 300 };

describe('canon markets: live count on the endpoint, floor in the snapshot', () => {
  it('the live body refreshes, with the floor', () => {
    const { fields, bad } = phrasesForSnapshot(marketsAsFloor(LIVE), PREV, {});
    expect(bad).toEqual([]);
    expect(fields.markets).toBe('300+');
  });
  it('an unmeasured count (null) still carries the floor', () => {
    expect(marketsAsFloor({ ...LIVE, markets: null }).markets).toBe('300+');
  });
  it('an older body is unchanged, and a body with neither still refuses', () => {
    const old = { ...LIVE, markets: '310+', markets_floor: 300 };
    expect(marketsAsFloor(old)).toBe(old);
    const none = { ...LIVE, markets_floor: undefined };
    expect(phrasesForSnapshot(marketsAsFloor(none), PREV, {}).bad.join()).toMatch(/markets/);
  });
  it('ecosystem-sync reports the floor, so the committed 300+ is not drift', () => {
    expect(usableCanon(LIVE).canon.markets).toBe('300+');
  });
});
