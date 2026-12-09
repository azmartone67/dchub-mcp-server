// Grok 2026-12-08 (FIBER daily, run 5:34 PM Phoenix, planner 5.94). Each block went red on the lane first.
import { describe, it, expect } from 'vitest';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';

const fac = (slug, name, operator, city) => ({ data: { slug, name, operator, city, state: 'TX', status: 'Operational',
  floor_space_sqft: 144560, specs_not_on_record: ['power_mw'] } });
const search = (slug, name) => ({ count: 1, data: [{ slug, name, city: 'Dallas', state: 'TX', as_of: '2026-12-08' }] });
const pairRun = () => buildColocationAnswer({ intent: 'Compare Equinix DA11 and Digital Realty DFW18', intent_class: 'colocation',
  metro: null, metros: [], pair: { a: 'Equinix DA11', b: 'Digital Realty DFW18' } }, [
  { step: 1, tool: 'search_facilities', status: 'executed', args: { query: 'Equinix DA11' }, result: search('equinix-da11', 'Equinix DA11 Dallas') },
  { step: 2, tool: 'search_facilities', status: 'executed', args: { query: 'Digital Realty DFW18' }, result: search('dlr-dfw18', 'Digital Realty DFW18 Richardson') },
  { step: 3, tool: 'get_facility', status: 'executed', args: { slug: 'equinix-da11' }, result: fac('equinix-da11', 'Equinix DA11 Dallas', 'Equinix', 'Dallas') },
  { step: 4, tool: 'get_facility', status: 'executed', args: { slug: 'dlr-dfw18' }, result: fac('dlr-dfw18', 'Digital Realty DFW18 Richardson', 'Digital Realty', 'Richardson') },
], null);

describe('NEW 1b: one MW line per pair side', () => {
  it('power is "not on record" once, the other gaps join the same line', () => {
    const out = pairRun();
    const ne = out.not_established || [];
    for (const nm of ['DA11', 'DFW18']) {
      const powerLines = ne.filter((l) => l.includes(nm) && /power capacity/.test(l));
      expect(powerLines.length, JSON.stringify(ne)).toBe(1);
      expect(powerLines[0]).toMatch(/not on record in DC Hub; fiber carrier count, available space not in this read\./);
    }
  });
});

import { plainHeadline } from '../lib/headline-words.mjs';
import { routeDisplayName } from '../lib/fiber-answer.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';

describe('NEW 3: fb-d lead names its source once and spells Phoenix', () => {
  it('a source said twice after the tool name is put in words is said once', () => {
    const h = plainHeadline('Long-haul fiber routes on record touching both A and B: X (get_fiber_intel, DC Hub fiber routes, ingested as of 2026-03-15).');
    expect(h).toContain('(DC Hub fiber routes, ingested as of 2026-03-15)');
    expect(h).not.toMatch(/DC Hub fiber routes, DC Hub fiber routes/);
  });
  it('different sources in a row are kept', () => {
    expect(plainHeadline('x (get_peering_intel, PeeringDB counts).')).toBe('x (PeeringDB read, PeeringDB counts).');
  });
  it('route display fixes Pheonix', () => {
    expect(routeDisplayName('Windstream National Core Network [La - Pheonix - Dallas]')).toBe('Windstream National Core Network [La - Phoenix - Dallas]');
  });
});

describe('item 9: a keyless plan step says the nearest carrier is withheld, not "not named"', () => {
  const p = { lat: 41.8536, lon: -87.618, near_net_bucket: 'on-net', nearest_carrier_km: 0.01,
    provenance: { completeness: 'partial_preview', withheld_fields: ['carrier_count', 'top_carriers'] } };
  it('reads provenance.withheld_fields', () => {
    const t = factsFromStep('get_fiber_readiness', p, { lat: 41.8536, lon: -87.618 }).map((f) => f.text).join(' ');
    expect(t).toMatch(/carrier name withheld at this access level/);
    expect(t).not.toMatch(/not named in this read/);
  });
});

import { coloSignals } from '../lib/colocation-plan.mjs';
import { searchFacilitiesFacts } from '../lib/plan-step-facts.mjs';

describe('item 6: a stale named row is labelled even when a newer row is fresh', () => {
  const row = (name, slug, as_of) => ({ as_of, city: 'Ashburn', name, provider: 'X', slug, state: 'VA', verification: 'verified' });
  const rows = [row('Equinix DC21', 'eq-dc21', '2026-12-08'), row('Aligned Ashburn Campus', 'aligned-ash', '2026-03-30'), row('CyrusOne Sterling', 'cy-st', '2026-12-08')];
  const Q = 'I need about 500 kW of colocation in Ashburn. Which facilities fit?';
  const cs = coloSignals(Q, {});
  const a = buildColocationAnswer({ intent: Q, intent_class: 'colocation', metro: cs.metro, metros: [], kw: cs.kw, today: '2026-12-08' }, [
    { step: 1, tool: 'search_facilities', status: 'gated_preview', args: { city: 'Ashburn', state: 'VA', limit: 10 }, result: { data: rows, total_matching: 5 } },
  ], null);
  it('the lead names the old row with its date and the 90-day label', () => {
    expect(a.headline).toMatch(/Aligned Ashburn Campus: record last read 2026-03-30, over 90 days ago/);
  });
  it('the summary fact is stamped as a range and dated by the oldest row', () => {
    const [f] = searchFacilitiesFacts({ data: rows, total_matching: 5 }, { city: 'Ashburn', state: 'VA' });
    expect(f.text).toMatch(/rows as of 2026-03-30 to 2026-12-08/);
    expect(f.as_of).toBe('2026-03-30');
  });
});
