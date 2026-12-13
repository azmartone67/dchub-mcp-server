// Grok note 2026-12-12 6:45 PM: items 3 (Frankfurt), 4 (Dallas), 6 (Homer City distance band) and 7 (city permits).
import { describe, it, expect } from 'vitest';
import { heldProjectsText } from '../lib/keyless-lead-context.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { freshRowLeads, buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { marketVerdictFromSiteScore, withSiteScoreMarket, proximitySentence } from '../lib/site-verdict.mjs';
import { coveredCity, cityPermitsAsked, cityPermitsSection, cityPermitsSentence, createCityPermitsCache, cityPermitsOn } from '../lib/city-permits.mjs';

describe('item 3: a preview names no article the caller cannot open', () => {
  const rows = [{ status: 'announced', capacity: null, confidence: 'reported', names_withheld: true }];
  it('the withheld lead gives the count and the withheld clause only', () => {
    const t = heldProjectsText({ data: rows }, rows, { label: 'In the pipeline in Frankfurt' });
    expect(t).toMatch(/^In the pipeline in Frankfurt: 1 project in this preview; the full project count, project names/);
    expect(t).not.toMatch(/article/);
  });
  it('the fact line agrees; a keyed read still says its source basis', () => {
    const p = { data: rows, trial_preview: true, confidence_coverage: { curated_count: null, reported_count: null } };
    const [f] = factsFromStep('get_pipeline', p, { market: 'frankfurt' });
    expect(f.text).toContain('1 project shown in this preview (the full count is withheld); MW withheld at this access level for it');
    expect(f.text).not.toMatch(/article/);
    const keyed = { data: [{ ...rows[0], capacity: 50, project: 'X' }], total_count: 1, confidence_coverage: { curated_count: 0, reported_count: 1 } };
    expect(factsFromStep('get_pipeline', keyed, { market: 'frankfurt' })[0].text).toMatch(/reported in a linked news article/);
  });
});

describe('item 4: the newest-read record leads', () => {
  const T = '2026-12-12';
  const old = { name: 'QTS DFW-3', as_of: '2026-03-30', fit: 'fits: 48 MW' };
  const mid = { name: 'B', as_of: '2026-11-01', fit: 'fits: 30 MW' };
  const fresh = { name: 'Flexential Dallas', as_of: '2026-12-04', fit: 'fits: 28.4 MW' };
  it('moves the newest fresh row first and keeps every row', () => {
    expect(freshRowLeads([old, mid, fresh], T).map((x) => x.name)).toEqual(['Flexential Dallas', 'QTS DFW-3', 'B']);
  });
  it('keeps the order when the first is fresh, none is, or the fresh one fits worse', () => {
    expect(freshRowLeads([mid, fresh], T)[0]).toBe(mid);
    expect(freshRowLeads([old], T)).toEqual([old]);
    expect(freshRowLeads([old, { ...fresh, fit: 'gap: 5 MW' }], T)[0]).toBe(old);
    expect(freshRowLeads([], T)).toEqual([]);
  });
  it('in the answer: the lead opens with the fresh row and the old one keeps its date label', () => {
    const row = (name, as_of, mw) => ({ name, provider: name.split(' ')[0], city: 'Dallas', state: 'TX', status: 'operational', power_mw: mw, as_of, slug: name.toLowerCase().replace(/ /g, '-') });
    const ex = [{ step: 1, tool: 'search_facilities', status: 'executed', args: { query: 'Dallas', min_capacity_mw: 20 },
      result: { data: [row('QTS DFW-3', '2026-03-30', 48), row('Flexential Dallas', '2026-12-04', 28.4)], total: 2 } }];
    const a = buildColocationAnswer({ intent: 'Dallas colocation capacity for 20 MW', intent_class: 'colocation', kw: 20000, today: T,
      metros: [{ label: 'Dallas', dcpi_slug: 'dallas', iso: 'ERCOT', state: 'TX' }] }, ex, new Map());
    expect(a.headline).toMatch(/Facilities on record [^:]*: Flexential Dallas/);
    expect(a.headline).toMatch(/QTS DFW-3: record last read 2026-03-30/);
  });
});

describe('item 6: Homer City distance band (DCHUB_KEYLESS_MARKET_KM_BAND, default OFF)', () => {
  const body = (o = {}) => ({ market_verdict: { market: 'Pittsburgh', slug: 'pittsburgh', verdict: 'AVOID', as_of: '2026-12-12', proximity: 'nearby_market', distance_km: null, _distance_km_withheld: true, ...o } });
  const on = (fn) => { process.env.DCHUB_KEYLESS_MARKET_KM_BAND = '1'; try { return fn(); } finally { delete process.env.DCHUB_KEYLESS_MARKET_KM_BAND; } };
  it('off: the sentence is unchanged and the block has no new key', () => {
    const m = marketVerdictFromSiteScore(body());
    expect(m).not.toHaveProperty('distance_band');
    expect(proximitySentence(m)).toContain('well away from its centre');
  });
  it('on: says more than 50 km, never the km, also on a location-named block', () => on(() => {
    const m = marketVerdictFromSiteScore(body({ distance_km: 68.4 }));
    expect(proximitySentence(m)).toContain('outside the Pittsburgh market, more than 50 km from its centre');
    expect(JSON.stringify(m)).not.toContain('68');
    const cur = { market: 'Pittsburgh', slug: 'pittsburgh', verdict: 'AVOID', as_of: '2026-12-12' };
    expect(proximitySentence(withSiteScoreMarket(cur, body()))).toContain('more than 50 km');
  }));
  it('on: an unknown distance or a nearer label claims no band', () => on(() => {
    expect(marketVerdictFromSiteScore(body({ _distance_km_withheld: undefined }))).not.toHaveProperty('distance_band');
    expect(marketVerdictFromSiteScore(body({ proximity: 'market_edge' }))).not.toHaveProperty('distance_band');
  }));
});

describe('item 7: recent city permits (DCHUB_PLAN_CITY_PERMITS, default OFF)', () => {
  const R = (o = {}) => ({ city_id: 'nyc', city: 'New York City', state: 'NY', permit_number: 'X01154964-I1-MS', issue_date: '2026-12-08', status: 'Permit Issued',
    permit_type: 'Renewal', description: 'In-row cooling at new data center on 4th floor', declared_value_usd: 7000000, address: '198 EAST 161 STREET',
    contractor_name: 'AWL INDUSTRIES INC', source_dataset: 'https://data.cityofnewyork.us/d/rbx6-tga4', ...o });
  it('is off by default', () => { expect(cityPermitsOn({})).toBe(false); expect(cityPermitsOn({ DCHUB_PLAN_CITY_PERMITS: '1' })).toBe(true); });
  it('matches only a covered city itself', () => {
    expect(coveredCity('new data center projects in NYC')).toBe('nyc');
    expect(coveredCity('data center projects', ['chicago'])).toBe('chicago');
    expect(coveredCity('projects in Evanston, Illinois')).toBe(null);
    expect(coveredCity('projects in Northern Virginia', ['northern-virginia'])).toBe(null);
    expect(coveredCity('projects in Cambridge, UK')).toBe(null);
    expect(coveredCity('projects in Montgomery County, TX')).toBe(null);
    expect(coveredCity('projects in Montgomery County, Maryland')).toBe('montgomery_county_md');
    expect(coveredCity('projects in the San Francisco Bay Area')).toBe(null);
    expect(coveredCity('Seattle vs Austin projects')).toBe(null);
  });
  it('is asked by project questions, not by power ones', () => {
    expect(cityPermitsAsked('What data center projects are in Chicago?')).toBe(true);
    expect(cityPermitsAsked('How much grid power is available in Chicago?', 'grid_headroom')).toBe(false);
  });
  it('every row cites its dataset and issue date; the value is dollars, never MW', () => {
    const s = cityPermitsSection({ permits: [R(), R({ permit_number: 'old', issue_date: '2026-11-20' })] }, 'nyc');
    expect(s.title).toBe('Recent permits mentioning data centers, from New York City open data');
    expect(s.rows[0]).toMatchObject({ permit_number: 'X01154964-I1-MS', as_of: '2026-12-08', declared_value_usd: 7000000, source_dataset: 'https://data.cityofnewyork.us/d/rbx6-tga4' });
    expect(JSON.stringify(s) + cityPermitsSentence(s)).not.toMatch(/\bMW\b|\bfree\b/i);
    expect(cityPermitsSentence(s)).toContain('as of 2026-12-08');
  });
  it('no section without rows, a date, a dataset, or for another city', () => {
    for (const b of [null, {}, { permits: [] }, { permits: [R({ issue_date: null })] }, { permits: [R({ source_dataset: 'javascript:1' })] }, { permits: [R({ city_id: 'chicago' })] }])
      expect(cityPermitsSection(b, 'nyc')).toBe(null);
    expect(cityPermitsSentence(null)).toBe('');
  });
  it('the cache never waits, keeps the last good copy for a day, and is null when off', async () => {
    let t = 0; let body = { http_status: 200, body: { permits: [R()] } };
    const c = createCityPermitsCache({ fetchRows: () => body, now: () => t, enabled: () => true });
    expect(c.get()).toBe(null);
    c.arm(); await c.refresh();
    expect(c.get().permits).toHaveLength(1);
    body = { http_status: 503, body: null }; t = 2 * 3600e3; expect(c.get().permits).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 0));
    t = 25 * 3600e3; expect(c.get()).toBe(null);
    const off = createCityPermitsCache({ fetchRows: () => body, enabled: () => false });
    expect(await off.refresh()).toBe(null); expect(off.get()).toBe(null);
  });
});
