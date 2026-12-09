// Grok 2026-12-09 F (FIBER NEW 4 recheck): "fiber and IX options in <metro>" closed with as_of 2026-03-17, the curated
// baseline's seed date, although its lead is the live PeeringDB read. The answer is dated by the read; 2026-03-17 stays
// only as baseline_as_of (the oldest input), as the "Which internet exchanges serve..." wording already did.
import { describe, it, expect } from 'vitest';
import { buildFiberAnswer } from '../lib/fiber-answer.mjs';

const ex = (tool, args, result, step = 1) => ({ step, tool, args, status: 'executed', ms: 10, result });
const metro = (m) => ex('get_metro_fiber', { market: m }, { market: m, baseline: { as_of: '2026-03-17' },
  summary: { total_carriers: 6, key_ix_points: ['Curated IX'], key_carrier_hotels: ['Curated Hotel'] } }, 1);
const peer = (extra = {}) => ex('get_peering_intel', { lat: 39.04, lon: -77.49 }, { citation: { retrieved_at: '2026-12-09T01:00:00Z' },
  connectivity: { facilities_nearby: 50, top_facilities: [{ name: 'Equinix DC1 - Ashburn', ix_count: 9, net_count: 530 },
    { name: 'CoreSite VA1 - Reston', ix_count: 4, net_count: 210 }], ...extra } }, 2);
const LIVE_IX = { ix_names: ['Equinix Ashburn', 'LINX NoVA'], ix_names_kind: 'exchange', ix_names_basis: 'PeeringDB ixfac + ix, read live' };
const READ_DAY = '2026-12-08'; // 01:00Z on 12-09 is 12-08 in Phoenix (lib/cite-day.mjs)

describe('fiber answer date follows the live PeeringDB read', () => {
  for (const [q, m] of [['fiber and IX options in Northern Virginia', 'Northern Virginia'],
                        ['fiber and IX options in Dallas', 'Dallas'],
                        ['IX options in Dallas TX', 'Dallas'],
                        ['Which internet exchanges serve Northern Virginia?', 'Northern Virginia']]) {
    it(q + ' (live exchange names)', () => {
      const a = buildFiberAnswer({ intent: q, intent_class: 'fiber' }, [metro(m), peer(LIVE_IX)], new Map());
      expect(a.as_of).toBe(READ_DAY);
      expect(a.cite_as).toBe(`DC Hub (dchub.cloud), as of ${READ_DAY}`);
      expect(a.baseline_as_of).toBe('2026-03-17');
      expect(a.source).not.toMatch(/as of 2026-03-17$/);
    });
  }
  it('curated IX list with a live network ranking beside it is dated by the read', () => {
    const a = buildFiberAnswer({ intent: 'fiber and IX options in Northern Virginia', intent_class: 'fiber' }, [metro('Northern Virginia'), peer()], new Map());
    if (/Facilities with the most networks on PeeringDB/.test(a.headline)) {
      expect(a.as_of).toBe(READ_DAY);
      expect(a.baseline_as_of).toBe('2026-03-17');
    }
  });
  it('a curated-only answer (no PeeringDB read) keeps the baseline date', () => {
    const a = buildFiberAnswer({ intent: 'fiber and IX options in Northern Virginia', intent_class: 'fiber' }, [metro('Northern Virginia')], new Map());
    expect(a.as_of).toBe('2026-03-17');
    expect(a.baseline_as_of).toBeUndefined();
  });
});

describe('Cheyenne (no curated metro): the live IX read dates the answer', () => {
  it('as_of is the PeeringDB read day, baseline kept as the oldest input', () => {
    const metroP = { market: 'Cheyenne', summary: null, carriers: [], baseline: { as_of: '2026-03-17' },
      curated_unavailable: { status: 'unavailable', reason: "no curated carrier profile matches 'Cheyenne'" } };
    const peerP = { connectivity: { facilities_nearby: 4, ix_names: [], ix_names_basis: 'PeeringDB ixfac + ix, read live', total_ix_presence: 0, total_networks: 13,
      top_facilities: [{ name: 'ACT Cheyenne', city: 'Cheyenne', ix_count: 0, net_count: 6 }] },
      location: { lat: 41.14, lng: -104.82, radius_deg: 0.5 }, citation: { retrieved_at: '2026-12-09T07:19:37Z' } };
    const a = buildFiberAnswer({ intent: 'fiber and IX options in Cheyenne WY' }, [
      { step: 1, tool: 'get_metro_fiber', status: 'executed', args: { market: 'Cheyenne' }, result: metroP },
      { step: 2, tool: 'get_peering_intel', status: 'executed', args: { lat: 41.14, lon: -104.82 }, result: peerP }], null);
    expect(a.headline).toMatch(/PeeringDB lists no internet exchange/);
    expect(a.as_of).toBe('2026-12-09');
    expect(a.as_of).not.toBe('2026-03-17');
  });
});
