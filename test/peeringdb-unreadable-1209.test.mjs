// Grok 2026-12-09: twelve back-to-back exchange asks tripped PeeringDB's anonymous limit (HTTP 429). The backend
// connectivity summary counted that as 0 facilities, and the answer led "PeeringDB lists no internet exchange within
// about 56 km of Paris". The backend now returns null counts with connectivity.peeringdb_unavailable; the answer says
// the read failed, never that there is none.
import { describe, it, expect } from 'vitest';
import { buildFiberAnswer } from '../lib/fiber-answer.mjs';

const metroP = { market: 'Paris', summary: null, carriers: [], baseline: { as_of: '2026-03-17' },
  curated_unavailable: { status: 'unavailable', reason: "no curated carrier profile matches 'Paris' (no curated market matches)" } };
const down = { connectivity: { score: null, level: 'Unknown', facilities_nearby: null, total_networks: null, total_ix_presence: null,
  top_facilities: [], peeringdb_unavailable: 'PeeringDB could not be read just now (HTTP 429), so nothing here is a count of zero; ask again in a few minutes.' },
  location: { lat: 48.86, lng: 2.35, radius_deg: 0.5 }, citation: { retrieved_at: '2026-12-09T22:06:57Z' } };
const run = (peerP, metro = metroP) => buildFiberAnswer({ intent: 'Which internet exchanges are in Paris?' }, [
  { step: 1, tool: 'get_metro_fiber', status: 'executed', args: { market: 'Paris' }, result: metro },
  { step: 2, tool: 'get_peering_intel', status: 'executed', args: { lat: 48.86, lon: 2.35 }, result: peerP },
], null);

describe('a refused PeeringDB read', () => {
  it('leads with the failed read, never "lists no internet exchange"', () => {
    const out = run(down);
    expect(out.headline).toMatch(/The live PeeringDB read within about 56 km of .+ failed just now/);
    expect(out.headline).toMatch(/not a finding of none/);
    expect(out.headline).not.toMatch(/lists no internet exchange/);
    expect(out.not_established.join(' ')).toMatch(/failed: PeeringDB could not be read just now \(HTTP 429\)/);
    expect(out.not_established.join(' ')).not.toMatch(/returned no per-facility rows/);
  });
  it('a curated list still answers, and says the live read failed', () => {
    const out = run(down, { market: 'Paris', summary: { total_carriers: 9, key_ix_points: ['France-IX'] }, baseline: { as_of: '2026-03-17' } });
    expect(out.headline).toMatch(/France-IX/);
    expect(out.headline).toMatch(/because the live PeeringDB read failed just now/);
  });
  it('a real empty read still says no exchange', () => {
    const out = run({ connectivity: { facilities_nearby: 0, total_ix_presence: 0, total_networks: 0, top_facilities: [] }, location: { radius_deg: 0.5 } });
    expect(out.headline).toMatch(/PeeringDB lists no internet exchange within about 56 km of /);
  });
});
