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

describe('NEW 5: xd-a pipeline steps follow the deduped shortlist', () => {
  it('the canvas shortlist is deduped before the harvest mints market slugs', async () => {
    const { _execHarvest, _canvasSlugsOnShortlist } = await import('../server.mjs');
    const { dedupeShortlistByMetro: _dedupeShortlistByMetro } = await import('../lib/cross-domain-answer.mjs');
    const body = { shortlist: [{ market: 'North Kansas City', slug: 'north-kansas-city-mo', iso: 'SPP' },
      { market: 'Kansas City', slug: 'kansas-city', iso: 'SPP' }, { market: 'La Vista', slug: 'la-vista-ne', iso: 'SPP' }],
    top_markets: [{ market_slug: 'kansas-city' }] };
    body.shortlist = _dedupeShortlistByMetro(body.shortlist);
    const fresh = {};
    _execHarvest(body, fresh, 3);
    expect(_canvasSlugsOnShortlist(body, fresh.slug)).toEqual(['north-kansas-city-mo', 'la-vista-ne']);
  });
  it('the executor dedupes before it harvests', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const d = src.indexOf('body.shortlist = _dedupeShortlistByMetro(body.shortlist)');
    const h = src.indexOf('_execHarvest(out.full || out.result, fresh');
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(h);
    expect(src.slice(h, h + 600)).toMatch(/fresh\.slug = _canvasSlugsOnShortlist\(/);
  });
});

import { marketIntelFact, alignQueueCountDates } from '../lib/cross-domain-answer.mjs';

describe('item 7: xd-b market lines carry the headline market', () => {
  const s = { tool: 'get_market_intel', step: 1, args: { market: 'ashburn' },
    p: { market: { name: 'Ashburn' }, stats: { facility_count: 448 }, as_of: '2026-12-08T12:00:00Z', siting: { dcpi: { verdict: 'AVOID', as_of: '2026-12-08' } } } };
  it('with a label, no line says "Ashburn"', () => {
    const t = marketIntelFact(s, 'Northern Virginia').map((f) => f.text).join(' ');
    expect(t).toMatch(/^Northern Virginia: 448 facilities tracked/);
    expect(t).toMatch(/Northern Virginia Data Center Power Index \(DCPI\) verdict: AVOID/);
    expect(t).not.toMatch(/Ashburn/);
  });
  it('without a label the record name stands', () => {
    expect(marketIntelFact(s)[0].text).toMatch(/^Ashburn: /);
  });
});

describe('item 8: one date for the 312 VA requests', () => {
  it('the derived timeline line takes the queue step\'s collected date', () => {
    const f = [
      { tool: 'get_refined_queue', as_of: null, collected_at: '2026-12-08', text: 'VA: 312 active generation requests (PJM queue file, collected 2026-12-08; a request count, not MW or headroom).' },
      { tool: 'get_power_availability_timeline', as_of: '2026-12-07', text: 'VA: 312 active generation requests located in the state (PJM queue rows) (DC Hub derived from ISO queues, as of 2026-12-07; congestion context, not a time to power).' }];
    alignQueueCountDates(f);
    expect(f[1].text).toContain('DC Hub derived from ISO queues, collected 2026-12-08');
    expect(f[1].text).not.toContain('2026-12-07');
  });
  it('a different count keeps its own date', () => {
    const f = [
      { tool: 'get_refined_queue', text: 'VA: 1,312 active generation requests (PJM queue file, collected 2026-12-08).' },
      { tool: 'get_power_availability_timeline', as_of: '2026-12-07', text: 'VA: 312 active generation requests located in the state (DC Hub derived from ISO queues, as of 2026-12-07; x).' }];
    alignQueueCountDates(f);
    expect(f[1].text).toContain('as of 2026-12-07');
  });
});

import { distinctBuildings } from '../lib/facility-names.mjs';

describe('NEW 1a: a preview row list never names one building twice', () => {
  const rows = [{ name: 'Equinix DA11 Dallas', provider: 'Equinix', city: 'Dallas', slug: 'eq-da11', as_of: '2026-12-08' },
    { name: 'Equinix DA11 - Dallas', provider: 'Equinix', city: 'Dallas', slug: 'eq-da11-dallas', as_of: '2026-12-08' },
    { name: 'Equinix DA4 - Dallas', provider: 'Equinix', city: 'Dallas', slug: 'eq-da4', as_of: '2026-12-08' },
    { name: 'Equinix DA6', provider: 'Equinix', city: 'Dallas', slug: 'eq-da6', as_of: '2026-12-08' }];
  it('twin names collapse; a twin keeper slug collapses too', () => {
    expect(distinctBuildings(rows).map((r) => r.slug)).toEqual(['eq-da11', 'eq-da4', 'eq-da6']);
    expect(distinctBuildings([rows[2], { name: 'Other', slug: 'x', canonical_slug: 'eq-da4' }]).map((r) => r.slug)).toEqual(['eq-da4']);
  });
  it('the search fact lists three distinct buildings', () => {
    const [f] = searchFacilitiesFacts({ data: rows, total_matching: 4 }, { query: 'Equinix DA11' });
    expect(f.text).toMatch(/DA11 Dallas/);
    expect(f.text).not.toMatch(/DA11 - Dallas/);
    expect(f.text).toMatch(/DA6/);
  });
});

import { buildFiberAnswer } from '../lib/fiber-answer.mjs';

describe('NEW 4: fb-e says why its IX names come from the curated baseline', () => {
  const ex = (tool, args, result, step = 1) => ({ step, tool, args, status: 'executed', ms: 10, result });
  const metro = ex('get_metro_fiber', { market: 'Northern Virginia' }, { market: 'Northern Virginia', baseline: { as_of: '2026-03-17' },
    summary: { total_carriers: 6, key_ix_points: ['Equinix Ashburn IX', 'DE-CIX New York (Ashburn PoP)'], key_carrier_hotels: ['Equinix DC1-DC21'] } }, 1);
  const peer = ex('get_peering_intel', { lat: 39.04, lon: -77.49 }, { connectivity: { facilities_nearby: 50,
    top_facilities: [{ name: 'Equinix DC1-DC15,DC21-DC22 - Ashburn', ix_count: 9, net_count: 530 }] } }, 2);
  it('with a live peering read beside it, the curated IX list names its reason in one clause', () => {
    const a = buildFiberAnswer({ intent: 'Which internet exchanges serve Northern Virginia?', intent_class: 'fiber' }, [metro, peer], new Map());
    expect(a.headline).toMatch(/curated metro baseline as of 2026-03-17; listed from the curated baseline because the live PeeringDB read gives IX counts per facility, not IX names\)/);
  });
});

describe('review: guards on the NEW 5 / item 7 changes', () => {
  it('a shortlist with no slugs keeps every minted slug', async () => {
    const { _canvasSlugsOnShortlist } = await import('../server.mjs');
    expect(_canvasSlugsOnShortlist({ shortlist: [{ market: 'North Kansas City' }] }, ['north-kansas-city-mo'])).toEqual(['north-kansas-city-mo']);
  });
});

describe('NEW 4: fb-e names the live PeeringDB exchanges when the backend serves them', () => {
  const ex = (tool, args, result, step = 1) => ({ step, tool, args, status: 'executed', ms: 10, result });
  const metro = ex('get_metro_fiber', { market: 'Northern Virginia' }, { market: 'Northern Virginia', baseline: { as_of: '2026-03-17' },
    summary: { total_carriers: 6, key_ix_points: ['Equinix Ashburn IX'], key_carrier_hotels: ['Equinix DC1-DC21'] } }, 1);
  const peer = (extra) => ex('get_peering_intel', { lat: 39.04, lon: -77.49 }, { citation: { retrieved_at: '2026-12-09T01:00:00Z' },
    connectivity: { facilities_nearby: 50, top_facilities: [{ name: 'Equinix DC1-DC15,DC21-DC22 - Ashburn', ix_count: 9, net_count: 530 }], ...extra } }, 2);
  const Q = 'Which internet exchanges serve Northern Virginia?';
  it('live names lead, dated by the read; no curated baseline in the lead', () => {
    const a = buildFiberAnswer({ intent: Q, intent_class: 'fiber' }, [metro, peer({ ix_names: ['Equinix Ashburn', 'DE-CIX Richmond'], ix_names_kind: 'exchange', ix_names_basis: 'PeeringDB ixfac + ix, read live' })], new Map());
    expect(a.headline).toMatch(/^Internet exchanges at the top PeeringDB facilities in Northern Virginia: Equinix Ashburn; DE-CIX Richmond \(PeeringDB, read live on 2026-12-08\)/);
    expect(a.headline).not.toMatch(/curated metro baseline/);
  });
  it('a cached read says its basis', () => {
    const a = buildFiberAnswer({ intent: Q, intent_class: 'fiber' }, [metro, peer({ ix_names: ['Equinix Ashburn'], ix_names_kind: 'exchange', ix_names_basis: 'PeeringDB ixfac + ix, cached read at most 24 hours old' })], new Map());
    expect(a.headline).toMatch(/Equinix Ashburn \(PeeringDB, cached read at most 24 hours old\)/);
  });
  it('the old backend shape (facility names, no ix_names_kind) is ignored: the curated list answers', () => {
    const a = buildFiberAnswer({ intent: Q, intent_class: 'fiber' }, [metro, peer({ ix_names: ['Equinix DC1-DC15,DC21-DC22 - Ashburn', 'CoreSite - Reston (VA1)'], ix_names_basis: 'PeeringDB ixfac, read live' })], new Map());
    expect(a.headline).not.toMatch(/CoreSite - Reston|DC1-DC15,DC21-DC22 - Ashburn;/);
    expect(a.headline).toMatch(/Equinix Ashburn IX/);
  });
  it('an unreadable list falls back to the curated list and says why', () => {
    const a = buildFiberAnswer({ intent: Q, intent_class: 'fiber' }, [metro, peer({ ix_names_unavailable: 'PeeringDB exchange list could not be read just now' })], new Map());
    expect(a.headline).toMatch(/curated metro baseline as of 2026-03-17; listed from the curated baseline because PeeringDB exchange list could not be read just now\)/);
  });
});

describe('item 7: a market count that moved more than 10% since the last daily read says so', () => {
  const step = (prior) => ({ tool: 'get_market_intel', step: 1, args: { market: 'northern-virginia' },
    p: { market: { name: 'Ashburn' }, as_of: '2026-12-09T03:00:00Z',
      stats: { facility_count: 448, total_power_mw: 9000, ...(prior ? { facility_count_prior: prior } : {}) } } });
  it('up 15% from the prior day', () => {
    const [f] = marketIntelFact(step({ facility_count: 390, as_of: '2026-12-07' }), 'Northern Virginia');
    expect(f.text).toMatch(/^Northern Virginia: 448 facilities tracked.*\. The count is up 15% from 390 on 2026-12-07 \(DC Hub's daily read, same count basis\)\.$/);
  });
  it('down moves say down', () => {
    const [f] = marketIntelFact(step({ facility_count: 520, as_of: '2026-12-07' }), 'Northern Virginia');
    expect(f.text).toMatch(/The count is down 14% from 520 on 2026-12-07/);
  });
  it('10% or less, or no prior, adds nothing', () => {
    for (const pr of [{ facility_count: 410, as_of: '2026-12-07' }, null, { facility_count: 0, as_of: '2026-12-07' }, { facility_count: 300 }]) {
      const [f] = marketIntelFact(step(pr), 'Northern Virginia');
      expect(f.text).not.toMatch(/The count is/);
    }
  });
});
