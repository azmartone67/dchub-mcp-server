// bench-x04-keyless-dc-figure-1212.test.mjs: QA answer bench x04 anon `dc_side`, red since 2026-12-06. Keyless, the
// metro ranking has one Texas market and no MW, so the lead's data-center side held no figure, while the facility search
// in the same answer said 5 rows at 100 MW or more and 345 with no published MW. Step results mirror that keyless run.
import { describe, it, expect } from 'vitest';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';
import { gradeAnswer } from '../lib/engine-grade.mjs';

const X04 = 'How soon can a 100 MW load get power in ERCOT, and which Texas metros already have the most data center capacity?';
const answer = ({ mw = null, facilities } = {}) => {
  const rows = facilities || { total: 5, mw_unpublished_excluded: 345,
    results: Array.from({ length: 5 }, (_, i) => ({ name: `Campus ${i}`, city: 'Dallas', state: 'TX', power_mw: 100 + i, as_of: '2026-03-30' })) };
  const exs = [
    { step: 1, tool: 'rank_markets', args: { criteria: 'most_capacity', region: 'us', limit: 50, state: 'TX' }, status: 'executed',
      result: { criteria: 'most_capacity', served_on: '2026-12-11', results: [{ rank: 6, city: 'Dallas', state: 'TX', total_mw: mw }] } },
    { step: 2, tool: 'search_facilities', args: { state: 'TX', min_capacity_mw: 100, limit: 10 }, status: 'executed', result: rows },
    { step: 3, tool: 'get_refined_queue', args: { state: 'TX' }, status: 'executed',
      result: { count_total_matching: 1697, filters_applied: { iso: 'ERCOT', state: 'TX', min_mw: 0 },
        freshness_by_iso: { ERCOT: { source_as_of: '2026-11-30T00:00:00+00:00', source_as_of_basis: 'source_file_date' } }, results: [] } },
  ];
  return buildCrossDomainAnswer({ intent: X04, intent_class: 'dc_power_place', place: { label: 'Texas', state: 'TX', iso: 'ERCOT' } },
    exs, new Map(exs.map((e) => [e, e.result])));
};

describe('x04 keyless: the data-center side of the lead has a figure', () => {
  it('names the market and the dated facility count, and keeps the queue figure', () => {
    const a = answer();
    const dc = a.headline.split(' Power: ')[0];
    expect(dc).toContain("markets in DC Hub's ranking: Dallas, MW withheld at this access level");
    expect(dc).toContain('5 facilities in TX on record at 100 MW or more, 345 more with no published MW (rows as of 2026-03-30)');
    expect(a.headline).toMatch(/Power: .*1,697 active requests \(as of 2026-11-30\)/);
    expect(a.headline.split(' Not established:')[0].length).toBeLessThanOrEqual(300);
  });
  it('every figure in that line is in facts[], word for word from the facility fact', () => {
    const fac = answer().facts.find((f) => f.tool === 'search_facilities').text;
    expect(fac).toContain('5 facilities in TX on record');
    expect(fac).toContain('345 more matching rows have no published MW');
  });
  it('the bench grader passes both sides and grounding', () => {
    const a = answer();
    const g = gradeAnswer({ id: 'x04', set: 'cross', intent: X04, sides: ['dc', 'energy'] },
      { result: { content: [{ type: 'text', text: a.headline }], structuredContent: { _entity: 'plan_execution', intent_class: 'dc_power_place', facts: a.facts } } });
    for (const k of ['dc_side', 'energy_side', 'grounded', 'figure_as_of']) expect([k, g.checks[k].status]).toEqual([k, 'PASS']);
  });
  it('with MW served, the ranking leads alone as before', () => {
    const h = answer({ mw: 1268 }).headline;
    expect(h).toContain('most capacity: Dallas 1,268 MW');
    expect(h).not.toMatch(/345|facilities in TX/);
  });
  it('a facility search that counted nothing adds no count', () => {
    const h = answer({ facilities: { total: 0, results: [] } }).headline;
    expect(h).toContain("in DC Hub's ranking: Dallas");
    expect(h).not.toMatch(/rows as of|no published MW/);
  });
});
