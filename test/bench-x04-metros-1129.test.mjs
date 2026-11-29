// bench-x04-metros-1129.test.mjs — QA answer bench 2026-11-29, x04 paid `names_place`: "How soon can a 100 MW load get
// power in ERCOT, and which Texas metros already have the most data center capacity?" named no Texas metro, because
// the dc_power_place plan read ten TX facilities and the power side but nothing ranked metros. The plan now reads
// rank_markets most_capacity (national top 50), its fact holds the rows to TX and names each metro with its MW, and the
// composed lead leads with it. Fixture rows mirror the live paid read of 2026-11-29 (Dallas #6, San Antonio #11 ...).
import { describe, it, expect, afterEach } from 'vitest';
import { metroRankAsk, metroRankState, dcPowerPlaceSequence } from '../lib/dc-power-place.mjs';
import { rankMarketsFacts, factsFromStep } from '../lib/plan-step-facts.mjs';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';
import { _planQuery } from '../server.mjs';

const X04 = 'How soon can a 100 MW load get power in ERCOT, and which Texas metros already have the most data center capacity?';
const ROWS = [['Ashburn', 'VA', 5793], ['Sterling', 'VA', 2652], ['Dallas', 'TX', 1268], ['Phoenix', 'AZ', 1591], ['San Antonio', 'TX', 897],
  ['Plano', 'TX', 814], ['Irving', 'TX', 460], ['Houston', 'TX', 388], ['Midlothian', 'TX', 300]];
const TX5 = [['Dallas', 1268], ['San Antonio', 897], ['Plano', 814], ['Irving', 460], ['Houston', 388]];
const rankResult = (mw = true) => ({ criteria: 'most_capacity', served_on: '2026-11-29', provenance: { as_of: null, retrieved_at: '2026-11-29T04:15:01Z' },
  results: ROWS.map(([city, state, m], i) => ({ rank: i + 1, city, state, total_mw: mw ? m : null, market: `${city.toLowerCase().replace(/ /g, '-')}-${state.toLowerCase()}` })) });
const ARGS = { criteria: 'most_capacity', region: 'us', limit: 50, state: 'TX' };

describe('metroRankAsk / metroRankState', () => {
  afterEach(() => { delete process.env.DCHUB_DC_PLACE_METRO_RANK; });
  it('reads a "which metros have the most data-center capacity" ask', () => {
    expect(metroRankAsk(X04)).toBe(true);
    expect(metroRankAsk('What are the largest markets in Virginia with the most data centers?')).toBe(true);
    expect(metroRankAsk('How soon can a 100 MW load get power in ERCOT?')).toBe(false);
    expect(metroRankAsk('Which utility serves the most load in Texas?')).toBe(false);
  });
  it('the state the rows are held to; none without a state', () => {
    expect(metroRankState('TX', X04)).toBe('TX');
    expect(metroRankState('va', X04)).toBe('VA');
    expect(metroRankState(null, X04)).toBeNull();
    expect(metroRankState('TX', 'How soon can a 100 MW load get power in ERCOT?')).toBeNull();
  });
  it('kill switch DCHUB_DC_PLACE_METRO_RANK=0', () => {
    process.env.DCHUB_DC_PLACE_METRO_RANK = '0';
    expect(metroRankState('TX', X04)).toBeNull();
  });
});

describe('the dc_power_place plan reads the metro ranking', () => {
  it('x04: rank_markets most_capacity, top 50 held to TX, ahead of the facility search and the power side', () => {
    const seq = _planQuery(X04, {}).recommended_sequence;
    expect(seq[0].tool).toBe('rank_markets');
    expect(seq[0].args_hint).toEqual(ARGS);
    expect(seq.map((s) => s.tool)).toEqual(expect.arrayContaining(['search_facilities', 'get_refined_queue', 'get_power_availability_timeline']));
  });
  it('no metro ask, or a named market: no ranking step', () => {
    expect(_planQuery('How soon can a 100 MW load get power in ERCOT?', {}).recommended_sequence.map((s) => s.tool)).not.toContain('rank_markets');
    expect(dcPowerPlaceSequence({ mw: 100 }, { state: 'TX', market: 'dallas', label: 'Dallas' }, null, X04).map((s) => s.tool)).not.toContain('rank_markets');
  });
});

describe('rankMarketsFacts', () => {
  it('holds the national rows to the state and names each metro with its MW and the day served', () => {
    const f = factsFromStep('rank_markets', rankResult(), ARGS);
    expect(f).toHaveLength(1);
    expect(f[0].text).toBe('Most data-center capacity in TX: Dallas 1,268 MW, San Antonio 897 MW, Plano 814 MW, Irving 460 MW, Houston 388 MW (DC Hub facility registry, operational MW, served 2026-11-29).');
    expect(f[0].as_of).toBeNull();
    expect(f[0].entity).toBe('TX');
  });
  it('no state in the args: the ranking as read', () => {
    expect(rankMarketsFacts(rankResult(), { criteria: 'most_capacity' })[0].text).toMatch(/^Most data-center capacity: Ashburn 5,793 MW, Sterling/);
  });
  it('no row in the state: no fact', () => {
    expect(rankMarketsFacts(rankResult(), { ...ARGS, state: 'OR' })).toEqual([]);
  });
  it('MW this caller cannot read: named, and not called the largest (its order is not by MW)', () => {
    const t = rankMarketsFacts(rankResult(false), ARGS)[0].text;
    expect(t).toBe("Data-center markets in TX in DC Hub's ranking: Dallas, San Antonio, Plano, Irving, Houston; capacity MW is withheld at this access level, so not ordered by MW (DC Hub facility registry, served 2026-11-29).");
    expect(t).not.toMatch(/most/i);
  });
  it('another criterion is not worded as capacity', () => {
    expect(rankMarketsFacts({ ...rankResult(), criteria: 'cheapest_power' }, ARGS)).toEqual([]);
  });
});

describe('the composed x04 lead names the Texas metros', () => {
  const exs = [
    { step: 1, tool: 'rank_markets', args: ARGS, status: 'executed', result: rankResult() },
    { step: 2, tool: 'search_facilities', args: { state: 'TX', min_capacity_mw: 100, limit: 10 }, status: 'executed',
      result: { total: 41, results: [{ name: 'Stargate Abilene', city: 'Abilene', state: 'TX', power_mw: 1200 }] } },
    { step: 3, tool: 'get_refined_queue', args: { state: 'TX' }, status: 'executed',
      result: { count_total_matching: 1847, filters_applied: { iso: 'ERCOT', state: 'TX', min_mw: 0 },
        freshness_by_iso: { ERCOT: { source_as_of: '2026-10-31T00:00:00+00:00', source_as_of_basis: 'source_file_date' } }, results: [] } },
    { step: 4, tool: 'get_power_availability_timeline', args: { state: 'TX', mw: 100 }, status: 'executed',
      result: { state: 'TX', sources: { planned_generators: { vintage: '2026-09-30' } }, timeline: [{ year: 2026, cumulative_firm_signal_mw: 16796, units: 5 }] } },
  ];
  const a = buildCrossDomainAnswer({ intent: X04, intent_class: 'dc_power_place', place: { label: 'Texas', state: 'TX', iso: 'ERCOT' } }, exs, new Map(exs.map((e) => [e, e.result])));
  it('every ranked Texas metro is in the headline, with its MW, and no other state\'s', () => {
    expect(a).not.toBeNull();
    for (const [city, mw] of TX5) expect(a.headline).toContain(`${city} ${mw.toLocaleString('en-US')} MW`);
    expect(a.headline).toMatch(/Data centers: most capacity: Dallas/);
    expect(a.headline).not.toMatch(/Ashburn|Phoenix/);
  });
  it('the power side still reaches the lead beside the metros', () => {
    expect(a.headline).toMatch(/Power: .*(?:1,847 .*requests|16,796 MW)/);
    // the fitted part; "Not established: ..." is appended after the fit, as on every place answer
    expect(a.headline.split(' Not established:')[0].length).toBeLessThanOrEqual(300);
  });
  it('the facility search the ranking displaced stays in facts and evidence', () => {
    const fac = '41 facilities in TX on record, e.g. Stargate Abilene (DC Hub; the rows carry no date).';
    expect(a.evidence).toContain(fac);
    expect(a.facts.map((f) => f.text)).toContain(fac);
    expect(a.headline).not.toContain('41 facilities');
  });
  it('the ranking line is a fact (grounded)', () => {
    expect(a.facts.some((f) => f.tool === 'rank_markets' && f.text.includes('Dallas 1,268 MW'))).toBe(true);
  });
});
