// colo-facility-first-1201.test.mjs: December plan, colocation answers (Grok's six, 2026-12-01).
//
// Live 2026-12-01 (planner 5.68): "I need about 500 kW of colocation in Ashburn. Which facilities fit?" led with
// "DCPI for Northern Virginia: AVOID, composite 20.1/100" and then preview rows dated 2026-03-30. Now:
//   1. a sized ask about one metro leads with the facility rows (name, operator, status, MW if published, as_of, link,
//      one fit-or-gap line per row), the DCPI verdict second; a size filter that was not applied ranks by published MW;
//   2. a two-facility compare carries a side-by-side table;
//   3. an "available now" ask leads facility-first and names where capacity is asked (source_capacity / listings);
//   4. a price ask quotes no price, says what drives price from DC Hub's power data and that third-party indices exist;
//   5. a place-level "fastest power" ask leads with time to power by place and says the generation queue is not load;
//   6. a row date older than 90 days is said in the lead ("facility rows last read <date>").
import { describe, it, expect, afterEach } from 'vitest';
import {
  buildColocationAnswer, facilityRowsTable, staleNewest, facilityFirstGuide, rowsTableMd,
  CAPACITY_ASK_LINE, THIRD_PARTY_PRICE_LINE, QUEUE_NOT_LOAD, NO_AVAILABILITY_FEED, FACILITY_PAGE,
} from '../lib/colocation-answer.mjs';
import { coloSignals, coloPricingSequence, COLO_METROS } from '../lib/colocation-plan.mjs';
import { withKeylessHeldVerdicts } from '../lib/dcpi-hold-verdicts.mjs';

const TODAY = '2026-12-01';
const ex = (step, tool, args, result, status = 'executed') => ({ step, tool, args, status, result });
const metro = (id) => COLO_METROS.find((m) => m.id === id);
// A preview facility row exactly as live search_facilities served it on 2026-12-01 (no MW, no status).
const vantage = (n, slug) => ({ as_of: '2026-03-30', city: 'Ashburn', name: `Ashburn ${n}, VA, United States`, provider: 'Vantage Data Centers',
  slug, state: 'VA', verification: 'verified' });
const ASHBURN_ROWS = [vantage('II', 'vantage-data-centers-ashburn-ii-va-united-states-54315501'),
  vantage('III', 'vantage-data-centers-ashburn-iii-va-united-states-ddcf13f5'), vantage('I', 'vantage-data-centers-ashburn-i-va-united-states-d21021d5')];
// get_grid_intelligence at preview depth: avg_time_to_power_months withheld, the ISO-level typical figure in answer.facts.
const PJM_PREVIEW = { ok: true, iso: 'PJM', as_of: '2026-12-01', answer: { facts: [
  { name: 'iso_typical_time_to_power_months', value: 50, unit: 'months', as_of: '2026-12-01' },
  { name: 'generation_queue_gw', value: 373, unit: 'GW', as_of: '2026-12-01' }] } };
const Q1 = 'I need about 500 kW of colocation in Ashburn. Which facilities fit?';

describe('1. Ashburn ~500 kW leads with facility rows, the verdict second', () => {
  const cs = coloSignals(Q1, {});
  const executed = [
    ex(1, 'get_market_dcpi_rank', { market_slug: 'northern-virginia' }, { market_slug: 'ashburn', verdict: 'AVOID', composite_score: 20.1, computed_at: '2026-12-01T10:00:00Z' }),
    ex(2, 'search_facilities', { city: 'Ashburn', state: 'VA', limit: 10, min_capacity_mw: 0.5 },
      { data: ASHBURN_ROWS, total_matching: null, _params_not_applied: ['min_capacity_mw'] }, 'gated_preview'),
    ex(3, 'get_grid_intelligence', { iso: 'PJM' }, PJM_PREVIEW, 'gated_preview'),
  ];
  const a = buildColocationAnswer({ intent: Q1, intent_class: 'colocation', metro: cs.metro, metros: [], kw: cs.kw, today: TODAY }, executed, null);

  it('the lead is the rows, with the age line, then the size note, then the DCPI verdict', () => {
    expect(cs.kw).toBe(500);
    expect(a.headline.startsWith('Facilities on record for "Ashburn": Vantage Ashburn II; Vantage Ashburn III; Vantage Ashburn I')).toBe(true);
    expect(a.headline).toContain('(facility rows last read 2026-03-30, over 90 days ago)');
    expect(a.headline).toContain('The 500 kW size filter was not applied at this access level and no row here publishes MW, so fit is not checked.');
    const iRows = a.headline.indexOf('Facilities on record');
    const iDcpi = a.headline.indexOf('Data Center Power Index (DCPI) for Northern Virginia: AVOID, composite 20.1/100');
    expect(iRows).toBe(0);
    expect(iDcpi).toBeGreaterThan(iRows);
    expect(a.verdict).toMatchObject({ value: 'AVOID', subject: 'northern-virginia' });
  });
  it('each row: name, operator, as_of, link and a fit line; no MW invented', () => {
    expect(a.facility_first).toBe(true);
    expect(a.facility_rows).toHaveLength(3);
    expect(a.facility_rows[0]).toEqual({ name: 'Vantage Ashburn II', operator: 'Vantage', city: 'Ashburn, VA', as_of: '2026-03-30',
      slug: 'vantage-data-centers-ashburn-ii-va-united-states-54315501',
      url: `${FACILITY_PAGE}vantage-data-centers-ashburn-ii-va-united-states-54315501`, fit: 'size not checked: no MW at this access level' });
    for (const r of a.facility_rows) expect(r.mw).toBeUndefined();
  });
  it('a preview grid read states the ISO-level time to power instead of "not in this read"', () => {
    expect(a.evidence.join(' ')).toContain('PJM typical time to power: about 50 months (ISO-level, filings-derived, not a promise for any site; as of 2026-12-01)');
    expect(a.evidence.join(' ')).not.toContain('its time-to-power figure is not in this read');
  });
  it('the answer guide leads with the rows and states the verdict second', () => {
    const g = facilityFirstGuide(a, 'DROPPED — x. LEAD WITH THE VERDICT — this run returned: ashburn: AVOID (20.1). State that first, before the supporting reads; if it is AVOID or CAUTION, say so plainly.');
    expect(g.startsWith('LEAD WITH THE FACILITY ROWS')).toBe(true);
    expect(g).toContain('STATE THE VERDICT SECOND — this run returned: ashburn: AVOID (20.1). State it right after the facility rows;');
    expect(g).not.toContain('LEAD WITH THE VERDICT');
    // control: an answer that is not facility-first keeps the guide byte for byte
    expect(facilityFirstGuide({ kind: 'colocation' }, 'LEAD WITH THE VERDICT — x. State that first, before the supporting reads;'))
      .toBe('LEAD WITH THE VERDICT — x. State that first, before the supporting reads;');
  });
  it('control: a colocation ask with no size, availability or price word keeps the verdict first', () => {
    const b = buildColocationAnswer({ intent: 'Colocation options in Ashburn', intent_class: 'colocation', metro: cs.metro, metros: [], kw: null, today: TODAY }, executed, null);
    expect(b.headline.startsWith('Data Center Power Index (DCPI) for Northern Virginia')).toBe(true);
    expect(b.facility_first).toBeUndefined();
  });
});

describe('1b. size not applied: rows rank by published MW (a proxy); fit or gap per row', () => {
  const rows = [{ name: 'Small', slug: 'small-1', power_mw: 0.3, as_of: '2026-11-20' }, { name: 'NoMw', slug: 'nomw-1', as_of: '2026-11-20' },
    { name: 'Big', slug: 'big-1', power_mw: 48, status: 'Operational', as_of: '2026-11-20' }];
  it('MW rows first, largest first; each says fits, gap or not checked', () => {
    const t = facilityRowsTable(rows, { kw: 500, notApplied: true });
    expect(t.map((x) => x.name)).toEqual(['Big', 'Small', 'NoMw']);
    expect(t[0].fit).toMatch(/^fits: 48 MW published, at or above 500 kW/);
    expect(t[1].fit).toBe('gap: 0.3 MW published, below the 500 kW asked');
    expect(t[2].fit).toBe('size not checked: no MW at this access level');
  });
  it('the lead says the proxy ranking, and fresh rows carry no age line', () => {
    const a = buildColocationAnswer({ intent: '500 kW colo in Dallas', intent_class: 'colocation', metro: metro('dallas'), metros: [], kw: 500, today: TODAY },
      [ex(1, 'search_facilities', { query: 'Dallas', state: 'TX', min_capacity_mw: 0.5 }, { data: rows, _params_not_applied: ['min_capacity_mw'] })], null);
    expect(a.headline).toMatch(/^Facilities on record for "Dallas": Big \(Operational, 48 MW published, fits\); Small \(0\.3 MW published, gap\); NoMw \(facility records as of 2026-11-20\)\./);
    expect(a.headline).toContain('rows are ranked by published MW (a proxy)');
    expect(a.headline).not.toMatch(/last read/);
  });
  it('staleNewest: the newest row date, only when older than 90 days', () => {
    expect(staleNewest(['2026-03-30', '2026-02-01'], TODAY)).toBe('2026-03-30');
    expect(staleNewest(['2026-03-30', '2026-11-30'], TODAY)).toBeNull();
    expect(staleNewest([], TODAY)).toBeNull();
  });
});

describe('1c. named rows in the searched city lead (QA 2026-12-01, Dallas shortlist)', () => {
  it('Dallas rows ahead of Carrollton and Plano; a city-only name never leads', () => {
    const rows = [{ name: 'Carrollton', provider: 'CyrusOne', city: 'Carrollton', slug: 'c1', as_of: '2026-03-30' },
      { name: 'Plano', provider: 'DataBank', city: 'Plano', slug: 'p1', as_of: '2026-03-30' },
      { name: 'Dallas, TX', city: 'Dallas', slug: 'd0', as_of: '2026-03-30' },
      { name: 'DFW36', provider: 'Digital Realty', city: 'Dallas', slug: 'd1', as_of: '2026-03-30' }];
    const a = buildColocationAnswer({ intent: 'Shortlist colocation facilities in Dallas for a 500 kW deployment', intent_class: 'colocation',
      metro: metro('dallas'), metros: [], kw: 500, today: TODAY },
    [ex(1, 'search_facilities', { query: 'Dallas', state: 'TX', min_capacity_mw: 0.5 }, { data: rows, _params_not_applied: ['min_capacity_mw'] })], null);
    expect(a.facility_rows[0].name).toBe('Digital Realty DFW36');
    expect(a.headline.startsWith('Facilities on record for "Dallas": Digital Realty DFW36;')).toBe(true);
  });
});

describe('4b. Denver 200 kW cost: the energy component in kWh, no dollar product', () => {
  it('kW x 730 kWh a month and the rate with its source and date, after the verdict', () => {
    const a = buildColocationAnswer({ intent: 'What does 200 kW of colocation cost per kW in Denver?', intent_class: 'pricing_out_of_scope',
      metro: metro('denver'), metros: [], kw: 200, today: TODAY }, [
      ex(1, 'get_market_dcpi_rank', { market_slug: 'denver' }, { verdict: 'CAUTION', composite_score: 40, computed_at: '2026-12-01T00:00:00Z' }),
      ex(2, 'get_energy_prices', { state: 'CO' }, { ok: true, _entity: 'energy', as_of: '2026-08-31', filter: { state: 'CO' },
        taste: { headline: { name: 'retail_rate_cents_kwh', value: 9.5, unit: 'cents/kWh', sector: 'all-sector average', window: '2026', as_of: '2026-08-31' } } }),
    ], null);
    expect(a.headline).toContain('Energy component: a kW drawn at full load is about 730 kWh a month (24 h x 365 d / 12), so 200 kW is about 146,000 kWh a month; CO all-sector average retail electricity rate: 9.5 cents/kWh');
    expect(a.headline.indexOf('Energy component')).toBeGreaterThan(a.headline.indexOf('Data Center Power Index (DCPI) for Denver'));
    expect(a.headline).not.toMatch(/\$/);
  });
});

describe('2. Dallas two-site compare returns a side-by-side table', () => {
  const Q = 'Compare Equinix DA11 and Digital Realty DFW36 in Dallas for colocation';
  const cs = coloSignals(Q, {});
  const da11 = { slug: 'equinix-da11-dallas-1a', name: 'DA11 - Dallas', provider: 'Equinix', city: 'Dallas', state: 'TX', as_of: '2026-11-17' };
  const dfw = { slug: 'digital-realty-dfw36-2b', name: 'DFW36', provider: 'Digital Realty', city: 'Dallas', state: 'TX', as_of: '2026-03-30' };
  const a = buildColocationAnswer({ intent: Q, intent_class: 'colocation', metro: cs.metro, metros: [], pair: cs.pair, today: TODAY }, [
    ex(1, 'search_facilities', { query: cs.pair.a }, { data: [da11] }), ex(2, 'search_facilities', { query: cs.pair.b }, { data: [dfw] }),
    ex(3, 'get_facility', { slug: da11.slug }, { data: { ...da11, operator: 'Equinix', status: 'Operational', power_mw: 20 } }),
    ex(4, 'get_facility', { slug: dfw.slug }, { data: { ...dfw, operator: 'Digital Realty', status: 'Operational' } }),
  ], null);
  it('the pair resolves and the answer carries the table (operator, status, MW if published, as_of, link)', () => {
    expect(cs.pair).toEqual({ a: 'Equinix DA11', b: 'Digital Realty DFW36' });
    expect(a.facility_first).toBe(true);
    expect(a.facility_rows).toEqual([
      { name: 'DA11 - Dallas', operator: 'Equinix', city: 'Dallas, TX', status: 'Operational', mw: 20, as_of: '2026-11-17', slug: da11.slug, url: `${FACILITY_PAGE}${da11.slug}` },
      { name: 'DFW36', operator: 'Digital Realty', city: 'Dallas, TX', status: 'Operational', as_of: '2026-03-30', slug: dfw.slug, url: `${FACILITY_PAGE}${dfw.slug}` }]);
    expect(a.table_md.split('\n')[0]).toBe('| Facility | Operator | Status | MW (published) | Record as of |');
    expect(a.table_md).toContain(`| DFW36 | Digital Realty | Operational | not published here | 2026-03-30 |`);
    expect(a.facility_rows.some((r) => r.url === FACILITY_PAGE + dfw.slug)).toBe(true);   // the link rides the row
    expect(a.headline.startsWith('DA11 - Dallas (')).toBe(true);
  });
  it('rowsTableMd escapes a pipe in a cell', () => {
    expect(rowsTableMd([{ name: 'A|B' }])).toContain('| A/B | - | - | not published here | - |');
  });
});

describe('3. Atlanta "available now" leads facility-first and names where capacity is asked', () => {
  const Q = 'What colocation is available right now in Atlanta?';
  const rows = [{ name: 'Atlanta Metro', provider: 'QTS', slug: 'qts-atlanta-metro-1a', as_of: '2026-03-30' }];
  const a = buildColocationAnswer({ intent: Q, intent_class: 'colocation', metro: metro('atlanta'), metros: [], today: TODAY }, [
    ex(1, 'get_market_dcpi_rank', { market_slug: 'atlanta' }, { verdict: 'AVOID', composite_score: 20.7, computed_at: '2026-12-01T00:00:00Z' }),
    ex(2, 'search_facilities', { query: 'Atlanta', state: 'GA' }, { data: rows }),
  ], null);
  it('rows, age, no-feed line, capacity line, then the verdict; no price or plan wording', () => {
    const h = a.headline;
    expect(h.startsWith('Facilities on record for "Atlanta": QTS Atlanta Metro (facility rows last read 2026-03-30, over 90 days ago).')).toBe(true);
    expect(h.indexOf(NO_AVAILABILITY_FEED)).toBeGreaterThan(0);
    expect(h.indexOf(CAPACITY_ASK_LINE)).toBeGreaterThan(h.indexOf(NO_AVAILABILITY_FEED));
    expect(h.indexOf('Data Center Power Index (DCPI) for Atlanta: AVOID')).toBeGreaterThan(h.indexOf(CAPACITY_ASK_LINE));
    expect(CAPACITY_ASK_LINE).toContain('source_capacity');
    expect(CAPACITY_ASK_LINE).toContain('https://dchub.cloud/listings');
    expect(JSON.stringify(a)).not.toMatch(/\$\s?\d|cents\/kWh|\bPro\b|\bplan\b|free tier|per month/i);
    expect(a.availability_ask).toBe(true);
  });
});

describe('4. Phoenix cost: facility-first, no price, drivers from DC Hub power data, hold kept', () => {
  const Q = 'What does colocation cost in Phoenix?';
  const cs = coloSignals(Q, {});
  it('the price plan reads the metro facilities and the state power timeline (Phoenix is on no RTO)', () => {
    const seq = coloPricingSequence({ __colo: cs });
    expect(seq.map((s) => s.tool)).toEqual(['get_market_dcpi_rank', 'search_facilities', 'get_energy_prices', 'get_power_availability_timeline', 'get_tax_incentives']);
    expect(seq.every((s) => s.depends_on.length === 0)).toBe(true);   // one wave: no added sequential latency
  });
  const rows = [{ name: 'PHX10', provider: 'Iron Mountain', slug: 'iron-mountain-phx10-9z', as_of: '2026-03-30' }];
  const steps = [
    ex(1, 'get_market_dcpi_rank', { market_slug: 'phoenix' }, { market_name: 'Phoenix', verdict: 'CAUTION', composite_score: 43.5, computed_at: '2026-12-01T00:00:00Z' }),
    ex(2, 'search_facilities', { query: 'Phoenix', state: 'AZ' }, { data: rows }),
    ex(3, 'get_energy_prices', { state: 'AZ' }, { ok: true, _entity: 'energy', as_of: '2026-08-31', filter: { state: 'AZ' },
      taste: { headline: { name: 'retail_rate_cents_kwh', value: 10.03, unit: 'cents/kWh', sector: 'all-sector average', window: '2026', as_of: '2026-08-31' } } }),
  ];
  const a = buildColocationAnswer({ intent: Q, intent_class: 'pricing_out_of_scope', metro: cs.metro, metros: [], today: TODAY }, steps, null);
  it('rows lead; "doesn\'t publish"; third-party indices without names or figures; drivers line; no price figure', () => {
    const h = a.headline;
    expect(h.startsWith('Facilities on record for "Phoenix": Iron Mountain PHX10 (facility rows last read 2026-03-30, over 90 days ago).')).toBe(true);
    expect(h).toContain("DC Hub doesn't publish colocation pricing.");
    expect(h).toContain(THIRD_PARTY_PRICE_LINE);
    expect(h).toMatch(/What drives price in Phoenix: power availability \(the DCPI verdict\), grid stress and time to power/);
    expect(h).not.toMatch(/\$|\/kW\b|per kW/i);
    // The energy component, in kWh, after the verdict, with the rate DC Hub read (source + as_of), no dollar product.
    const iE = h.indexOf('Energy component: a kW drawn at full load is about 730 kWh a month (24 h x 365 d / 12); AZ all-sector average retail electricity rate: 10.03 cents/kWh (2026 average, EIA, as of 2026-08-31).');
    expect(iE).toBeGreaterThan(h.indexOf('Data Center Power Index (DCPI) for Phoenix: CAUTION'));
    expect(a.evidence[a.evidence.length - 1]).toMatch(/10\.03 cents\/kWh/);   // the energy rate is the last evidence line
  });
  it('keyless hold #117162 still drops the Phoenix verdict and keeps the facility lead', () => {
    const prev = process.env.DCHUB_DCPI_HOLD_KEYLESS;
    process.env.DCHUB_DCPI_HOLD_KEYLESS = '1';
    try {
      const out = withKeylessHeldVerdicts({ structuredContent: { intent_answer: a } }, { keyless: true });
      const h = out.structuredContent.intent_answer.headline;
      expect(h).not.toMatch(/CAUTION|43\.5/);
      expect(h.startsWith('Facilities on record for "Phoenix": Iron Mountain PHX10')).toBe(true);
      expect(out.structuredContent.dcpi_hold.markets).toContain('phoenix');
    } finally { if (prev === undefined) delete process.env.DCHUB_DCPI_HOLD_KEYLESS; else process.env.DCHUB_DCPI_HOLD_KEYLESS = prev; }
  });
  it('a held DCPI read says held, never a verdict', () => {
    const held = [ex(1, 'get_market_dcpi_rank', { market_slug: 'phoenix' }, { market_name: 'Phoenix', dcpi_hold: { hold_id: '117162', markets: ['phoenix'] } }), steps[1]];
    const b = buildColocationAnswer({ intent: Q, intent_class: 'pricing_out_of_scope', metro: cs.metro, metros: [], today: TODAY }, held, null);
    expect(b.headline).toContain('Phoenix: DCPI verdict not available for this market right now.');
    expect(b.headline).not.toMatch(/hold #/);
    expect(b.headline).not.toMatch(/CAUTION|AVOID|BUILD/);
  });
});

describe('5. place-level fastest power: time to power by place leads; the queue is not load', () => {
  const Q = 'Which colocation market has the fastest power: Dallas or Phoenix?';
  const cs = coloSignals(Q, {});
  it('two metros with a fastest-power ask are compared', () => {
    expect(cs.compare).toBe(true);
    expect(cs.metros_named).toEqual(['dallas', 'phoenix']);
  });
  it('the lead is time to power per place, with the queue-is-not-load line', () => {
    const a = buildColocationAnswer({ intent: Q, intent_class: 'colocation', metros: [metro('dallas'), metro('phoenix')], today: TODAY }, [
      ex(1, 'get_grid_intelligence', { iso: 'ERCOT' }, { iso: 'ERCOT', as_of: '2026-12-01', answer: { facts: [{ name: 'iso_typical_time_to_power_months', value: 36, as_of: '2026-12-01' }] } }),
    ], null);
    expect(a.headline.startsWith('Time to power by place: Dallas-Fort Worth (ERCOT): about 36 months (as of 2026-12-01); Phoenix: no time to power in this read')).toBe(true);
    expect(a.headline).toContain(QUEUE_NOT_LOAD);
  });
});

afterEach(() => {});

describe('7. a facility ask about power states the grid figures after the names (Grok recheck 2026-12-02)', () => {
  const Q = 'Which colocation facilities in Dallas have power available for 5 MW?';
  // The live first full answer, 2026-12-03 05:49Z: no row publishes MW, the DCPI verdict is held, the grid step is full.
  const GRID = { iso: 'ERCOT', as_of: '2026-12-03T05:49:04Z', avg_time_to_power_months: 31.4, queue_depth_gw: 465.8,
    queue_depth_basis: 'generation_queue', queue_depth_as_of: '2026-11-30' };
  const rows = [{ name: 'Equinix Infomart', provider: 'Equinix', as_of: '2026-12-02', city: 'Dallas', state: 'TX', slug: 'equinix-infomart' }];
  const run = (intent, grid) => buildColocationAnswer({ intent, intent_class: 'colocation', metro: metro('dallas'), metros: [], kw: 5000, today: '2026-12-02' },
    [ex(1, 'search_facilities', { query: 'Dallas', state: 'TX' }, { data: rows, total_matching: 157 }), ex(2, 'get_grid_intelligence', { iso: 'ERCOT' }, grid)], null).headline;
  it('names first, then the dated grid figures, before the no-availability note', () => {
    const h = run(Q, GRID);
    expect(h.startsWith('Facilities on record for "Dallas": Equinix Infomart')).toBe(true);
    expect(h).toMatch(/ERCOT grid: about 31\.4 months to new grid power \(as of 2026-12-0[23]\); 465\.8 GW in the generation queue \(as of 2026-11-30\)\./);
    expect(h.indexOf('ERCOT grid:')).toBeLessThan(h.indexOf(NO_AVAILABILITY_FEED));
    expect(h.indexOf('465.8 GW')).toBeLessThan(330);   // inside the 600-character lead, which also carries the source line
  });
  it('CONTROL: withheld figures are left out, a large-load queue is not called generation, and no "power" in the ask adds nothing', () => {
    expect(run(Q, { iso: 'ERCOT', as_of: '2026-12-03', avg_time_to_power_months: null, queue_depth_gw: null })).not.toContain('ERCOT grid:');
    expect(run(Q, { ...GRID, queue_depth_basis: 'large_load' })).not.toContain('GW in the generation queue');
    expect(run('Which colocation facilities in Dallas fit 5 MW?', GRID)).not.toContain('ERCOT grid:');
  });
});
