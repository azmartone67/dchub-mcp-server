// ix-names-count-1209.test.mjs — Grok #742 (2026-12-09).
// A keyless peering read serves the first 3 exchange names and the backend's full count in _ix_names_total_in_pro
// (Dallas 9, Chicago 14). The fiber answer listed the 3 as if they were all; it now says "3 of N exchanges shown".
// The names keep the backend's order (ix_names_order) and the ix_names_kind 'exchange' gate is unchanged.
import { describe, it, expect } from 'vitest';
import { buildFiberAnswer } from '../lib/fiber-answer.mjs';

const ex = (tool, args, result, step = 1) => ({ step, tool, args, status: 'executed', ms: 10, result });
const metro = ex('get_metro_fiber', { market: 'Dallas-Fort Worth' }, { market: 'Dallas-Fort Worth', baseline: { as_of: '2026-03-17' },
  summary: { key_ix_points: ['DE-CIX Dallas'] } }, 2);
const peer = (extra) => ex('get_peering_intel', { lat: 32.78, lon: -96.8 }, { citation: { retrieved_at: '2026-12-09T19:00:00Z' },
  connectivity: { facilities_nearby: 50, ix_names_kind: 'exchange', ix_names_basis: 'PeeringDB ixfac + ix, cached read at most 24 hours old', ...extra } });
const Q = 'which internet exchanges are in Dallas';
const NAMES = ['Equinix Dallas', 'DE-CIX Dallas', 'MegaIX Dallas'];

describe('IX names: the keyless count says how many exchanges there are', () => {
  it('3 shown of 9: says "3 of 9 exchanges shown", names in the served order', () => {
    const a = buildFiberAnswer({ intent: Q, intent_class: 'fiber' }, [metro, peer({ ix_names: NAMES, _ix_names_total_in_pro: 9 })], new Map());
    expect(a.headline).toContain('Equinix Dallas; DE-CIX Dallas; MegaIX Dallas (3 of 9 exchanges shown)');
  });
  it('a full list (no total, or total equal to the names) adds no count', () => {
    for (const extra of [{ ix_names: NAMES }, { ix_names: NAMES, _ix_names_total_in_pro: 3 }]) {
      const a = buildFiberAnswer({ intent: Q, intent_class: 'fiber' }, [metro, peer(extra)], new Map());
      expect(a.headline).not.toMatch(/ of \d+ exchanges shown/);
      expect(a.headline).toContain('Equinix Dallas; DE-CIX Dallas; MegaIX Dallas');
    }
  });
  it('names without the exchange marker stay ignored, count or not', () => {
    const a = buildFiberAnswer({ intent: Q, intent_class: 'fiber' }, [metro, peer({ ix_names: NAMES, ix_names_kind: undefined, _ix_names_total_in_pro: 9 })], new Map());
    expect(a.headline).not.toMatch(/of 9 exchanges/);
  });
});
