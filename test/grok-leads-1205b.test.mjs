// grok-leads-1205b.test.mjs: planner 5.89 (Grok 2026-12-05 recheck). Each block failed on 5.88.
//   1 a providers ask leads with the market brief's ranked providers (Phoenix, Dallas), the same list keyed or keyless;
//   2 a US-wide providers ask reads large markets' briefs, not an unscoped search ("the search", undisclosed rows);
//   3 Frankfurt: a count / MW ask routes, reads the brief, and says withheld in the lead; no source_capacity {}.
import { describe, it, expect } from 'vitest';
import { _planQuery } from '../server.mjs';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { buildCapacitySidesAnswer } from '../lib/pipeline-status.mjs';
import { providersAsk, briefProviders, marketProvidersLine } from '../lib/market-providers.mjs';

const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const tools = (q) => _planQuery(q, {}).recommended_sequence.map((s) => [s.tool, s.args_hint]);
const PHX = { id: 'phoenix', label: 'Phoenix', dcpi_slug: 'phoenix', state: 'AZ', query: 'Phoenix' };
const PHX_BRIEF = { market: { name: 'Phoenix' }, as_of: '2026-12-05T06:27:42+00:00',
  top_providers: [{ name: 'CyrusOne', facilities: 12 }, { name: 'Microsoft', facilities: 7 }, { name: 'Csquare', facilities: 10 },
    { name: 'Digital Realty', facilities: 6 }, { name: 'Aligned', facilities: 5 }, { name: 'Vantage Data Centers', facilities: 5 }] };
const PREVIEW = { data: [{ name: 'Microsoft West Region', provider: 'Microsoft', as_of: '2026-03-30' }, { name: 'Vantage Phoenix Campus', provider: 'Vantage Data Centers', as_of: '2026-03-30' },
  { name: 'QTS Phoenix Campus', provider: 'QTS', as_of: '2026-03-30' }, { name: 'Phoenix, AZ', provider: 'Flexential', as_of: '2026-03-30' }] };
const FRA_HELD = { market: { id: 'frankfurt-de', name: 'Frankfurt' }, as_of: '2026-12-04T10:00:00+00:00',
  _top_providers_withheld: true, _facility_count_withheld: true, _total_power_mw_withheld: true, _mw_withheld: true };

describe('1 a providers ask leads with the ranked providers', () => {
  it('the ask is recognised', () => {
    for (const q of ['Who are the leasable colocation providers in Phoenix?', 'Colocation providers in Frankfurt and their capacity', 'which operators run colocation in Dallas']) expect(providersAsk(q), q).toBe(true);
    expect(providersAsk('Colocation options in Ashburn for 500 kW')).toBe(false);
  });
  it('a providers ask with fiber keeps get_facility inside six steps', () => {
    const t = tools('Which colocation providers in Chicago have the best fiber?').map((x) => x[0]);
    expect(t).toContain('get_facility');
    expect(t.length).toBeLessThanOrEqual(6);
  });
  it('Phoenix reads the brief', () => {
    expect(tools('Who are the leasable colocation providers in Phoenix?').map((x) => x[0])).toContain('get_market_intel');
  });
  it('the lead is the brief list, no cloud self-build, not the preview rows', () => {
    const a = buildColocationAnswer({ intent: 'Who are the leasable colocation providers in Phoenix?', intent_class: 'colocation', metro: PHX, providers: true },
      [ex(1, 'search_facilities', { query: 'Phoenix', state: 'AZ', limit: 10 }, PREVIEW), ex(2, 'get_market_intel', { market: 'phoenix' }, PHX_BRIEF)], new Map());
    expect(a.headline).toMatch(/^Colocation providers in Phoenix with the most facilities on record: CyrusOne \(12\), Csquare \(10\), Digital Realty \(6\), Aligned \(5\), Vantage Data Centers \(5\) \(facilities on record, all stages; DC Hub market brief, as of 2026-12-0[45]\)\./);
    expect(a.headline).not.toMatch(/Microsoft|Facilities on record for/);
    expect(a.facts.some((f) => f.tool === 'get_market_intel' && f.text === a.headline.split(').')[0] + ').')).toBe(true);
  });
  it('no providers asked: the answer is as before', () => {
    const a = buildColocationAnswer({ intent: 'Colocation in Phoenix', intent_class: 'colocation', metro: PHX },
      [ex(1, 'search_facilities', { query: 'Phoenix', state: 'AZ', limit: 10 }, PREVIEW), ex(2, 'get_market_intel', { market: 'phoenix' }, PHX_BRIEF)], new Map());
    expect(a.headline).not.toContain('most facilities on record');
  });
});

describe('2 US-wide providers', () => {
  it('reads three named market briefs, and any search is held to the US', () => {
    const t = tools('Leasable colocation providers in the US');
    const briefs = t.filter((x) => x[0] === 'get_market_intel');
    expect(briefs.map((x) => x[1].market)).toEqual(['northern-virginia', 'dallas', 'phoenix']);
    for (const s of t.filter((x) => x[0] === 'search_facilities')) expect(s[1].country).toBe('US');
    expect(t.every((x) => ['get_market_intel', 'search_facilities'].includes(x[0]))).toBe(true);
  });
  it('the briefs lead over the rows when the ask names the US (5.89 rows line not shown)', () => {
    const b = (name, list) => ({ market: { name }, as_of: '2026-12-05T06:00:00+00:00', top_providers: list.map(([n, f]) => ({ name: n, facilities: f })) });
    const rows = ['Equinix', 'Switch', 'DataBank'].map((p) => ({ provider: p, name: `${p} X1`, city: 'Dallas', state: 'TX', as_of: '2026-12-04' }));
    const a = buildColocationAnswer({ intent: 'Which colocation providers have leasable capacity across the US?', intent_class: 'colocation', metro: null, providers: true },
      [{ step: 1, tool: 'search_facilities', args: { country: 'US', limit: 25 }, status: 'executed', result: { data: rows } },
        { step: 2, tool: 'get_market_intel', args: { market: 'dallas' }, status: 'executed', result: b('Dallas', [['Equinix', 20], ['Digital Realty', 15]]) },
        { step: 3, tool: 'get_market_intel', args: { market: 'phoenix' }, status: 'executed', result: b('Phoenix', [['CyrusOne', 12]]) }], null);
    expect(a.headline.startsWith('Colocation providers with the most facilities on record in 2 large US markets')).toBe(true);
    expect(a.headline).not.toContain('Colocation providers on record across the US');
  });
  it('a state keeps its search', () => {
    expect(tools('Who are the colocation providers in Texas?').map((x) => x[0])).not.toEqual(['get_market_intel', 'get_market_intel', 'get_market_intel']);
  });
  it('the lead names each market and never says "the search"', () => {
    const b = (name, list) => ({ market: { name }, as_of: '2026-12-05T06:00:00+00:00', top_providers: list.map(([n, f]) => ({ name: n, facilities: f })) });
    const a = buildColocationAnswer({ intent: 'Leasable colocation providers in the US', intent_class: 'colocation', metro: null, providers: true },
      [ex(1, 'get_market_intel', { market: 'northern-virginia' }, b('Northern Virginia', [['Equinix', 30], ['Amazon Web Services', 40], ['Digital Realty', 25], ['CyrusOne', 12]])),
        ex(2, 'get_market_intel', { market: 'dallas' }, b('Dallas', [['Equinix', 18], ['DataBank', 16], ['Flexential', 14]])),
        ex(3, 'get_market_intel', { market: 'phoenix' }, PHX_BRIEF)], new Map());
    expect(a.headline).toMatch(/^Colocation providers with the most facilities on record in 3 large US markets \(DC Hub has no national ranking\): Northern Virginia: Equinix \(30\), Digital Realty \(25\), CyrusOne \(12\); Dallas: Equinix \(18\), DataBank \(16\), Flexential \(14\); Phoenix: CyrusOne \(12\), Csquare \(10\), Digital Realty \(6\)/);
    expect(a.headline).not.toMatch(/the search|Undisclosed|Amazon/);
  });
});

describe('3 Frankfurt', () => {
  it('a count and MW ask routes and reads the brief; no source_capacity without a place', () => {
    const t = tools('Frankfurt data centers: how many projects, how many MW?');
    expect(_planQuery('Frankfurt data centers: how many projects, how many MW?', {}).intent_class).toBe('dc_capacity');
    expect(t.map((x) => x[0])).toContain('get_market_intel');
    for (const [tool, a] of t) if (tool === 'source_capacity') expect(Object.keys(a || {}).length, JSON.stringify(a)).toBeGreaterThan(0);
  });
  it('the count lead says withheld for count and MW, and an all-stages read is not "Under construction"', () => {
    const a = buildCapacitySidesAnswer({ intent: 'Frankfurt data centers: how many projects, how many MW?', intent_class: 'dc_capacity' },
      [ex(1, 'get_pipeline', { market: 'frankfurt' }, { data: [{ project: 'firstcolo Frankfurt', company: 'firstcolo', status: 'announced', as_of: '2026-06-15' }] }),
        ex(2, 'get_market_intel', { market: 'frankfurt' }, FRA_HELD)], new Map());
    expect(a.headline).toMatch(/^Operational: Frankfurt: the facility count and MW are withheld at this access level \(DC Hub market brief, as of 2026-12-04\)\./);
    expect(a.headline).not.toContain('Under construction');
    expect(a.headline).not.toContain('no market brief was read');
  });
  it('a providers ask with a withheld list says so once and names no provider (5.91)', () => {
    const a = buildColocationAnswer({ intent: 'Colocation providers in Frankfurt and their capacity', intent_class: 'colocation', metro: null, providers: true, supply: true },
      [ex(1, 'get_market_intel', { market: 'frankfurt' }, FRA_HELD), ex(2, 'search_facilities', { country: 'DE', city: 'Frankfurt', limit: 25 }, { data: [{ name: 'Telehouse', provider: 'Telehouse', as_of: '2026-12-05' }] })], new Map());
    expect(a.headline).toBe('Frankfurt: the ranked provider list, facility count and MW are withheld at this access level (DC Hub market brief, as of 2026-12-04).');
  });
  for (const q of ['Colocation providers in Frankfurt and their capacity', 'colocation providers in Frankfurt']) {
    it(`a withheld ranked list names no provider in the lead or evidence: "${q}" (Grok 2026-12-06)`, () => {
      const rows = ['Equinix', 'Cogent Communications'].map((n) => ({ name: `${n} FRA`, provider: n, as_of: '2026-12-05' }));
      const supply = /capacity/.test(q);
      const a = buildColocationAnswer({ intent: q, intent_class: 'colocation', metro: null, providers: true, supply },
        [ex(1, 'get_market_intel', { market: 'frankfurt' }, FRA_HELD), ex(2, 'search_facilities', { country: 'DE', city: 'Frankfurt', limit: 25 }, { data: rows })], new Map());
      expect(a.headline).toMatch(/^Frankfurt: the ranked provider list/);
      expect(a.headline.match(/withheld at this access level/g) || []).toHaveLength(1);
      const all = JSON.stringify({ h: a.headline, e: a.evidence });
      expect(all).not.toMatch(/Equinix|Cogent/);
    });
  }
  it('briefProviders: nothing served and nothing withheld is null', () => {
    expect(briefProviders({ market: { name: 'X' } })).toBeNull();
    expect(marketProvidersLine([])).toBeNull();
  });
});
