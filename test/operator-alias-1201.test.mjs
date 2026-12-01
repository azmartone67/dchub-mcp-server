// operator-alias-1201.test.mjs — one operator filed under several names is searched under each and merged, and an
// operator-in-a-market question routes to that operator's sites (lib/operator-alias.mjs, planner facility_search).
import { describe, it, expect } from 'vitest';
import { operatorGroupFor, mergeGroupRows, searchOperatorGroup, operatorInText } from '../lib/operator-alias.mjs';
import { searchFacilitiesFacts } from '../lib/plan-step-facts.mjs';

const row = (provider, name, city, state, country = 'US', slug = null) =>
  ({ provider, name, city, state, country, slug: slug || `${provider}-${name}-${city}`.toLowerCase().replace(/[^a-z0-9]+/g, '-') });

describe('operatorGroupFor', () => {
  it('every filed name of the group resolves to the same group', () => {
    for (const n of ['Csquare', 'centersquare', 'Cyxtera', 'Evoque', 'Evoque Data Center Solutions Allen Texas', 'Cyxtera Den1 A']) {
      expect(operatorGroupFor(n) && operatorGroupFor(n).display).toBe('Csquare');
    }
  });
  it('another operator is not in the group', () => {
    expect(operatorGroupFor('Equinix')).toBe(null);
    expect(operatorGroupFor('Evoquex')).toBe(null);
    expect(operatorGroupFor('')).toBe(null);
  });
});

describe('mergeGroupRows', () => {
  const g = operatorGroupFor('Csquare');
  const bodies = [
    { alias: 'Csquare', body: { data: [row('Csquare', 'Csquare None', null, null)], pagination: { total: 1 } } },
    { alias: 'Centersquare', body: { data: [row('Centersquare', 'Centersquare Denver (DEN1)', 'Highlands Ranch', 'CO'),
      row('Centersquare', 'Centersquare Denver (DEN2)', 'Englewood', 'CO')], pagination: { total: 2 } } },
    { alias: 'Cyxtera', body: { data: [row('Cyxtera', 'Cyxtera SIN1 Singapore', 'Singapore', null, 'SG'),
      row('Cyxtera Den1 A', 'Cyxtera Den1 A', 'Highlands Ranch', null, '')], pagination: { total: 2 } } },
    { alias: 'Evoque', body: { data: [row('Evoque', 'Evoque Denver 1', 'Denver', 'CO'), row('Equinix', 'Equinix DE1 Evoque', 'Denver', 'CO')], pagination: { total: 2 } } },
  ];
  it('merges every filed name, drops placeholders, foreign Cyxtera sites, other operators and site-code duplicates', () => {
    const m = mergeGroupRows(bodies, g);
    const names = m.rows.map((r) => r.name);
    // "Cyxtera Den1 A" is a building label of its own (DEN1-A), kept; SIN1 (Singapore) left the group.
    expect(names).toEqual(['Centersquare Denver (DEN1)', 'Centersquare Denver (DEN2)', 'Cyxtera Den1 A', 'Evoque Denver 1']);
    expect(m.rows.every((r) => r.operator_group === 'Csquare')).toBe(true);
    expect(m.filed_as).toEqual({ Centersquare: 2, Cyxtera: 1, Evoque: 1 });
    expect(m.cap).toBe(null);
  });
  it('a capped (preview) search keeps its cap: the merge never serves more rows than one search did', () => {
    const capped = bodies.map((b) => ({ alias: b.alias, body: { ...b.body, pagination: { total: 50 } } }));
    const m = mergeGroupRows(capped, g);
    expect(m.cap).toBe(2);
    expect(m.rows.length).toBe(2);
  });
  it('one site filed under two names is one row', () => {
    const m = mergeGroupRows([
      { alias: 'Csquare', body: { data: [row('Csquare', 'Csquare SFO1', 'Santa Clara', 'CA')] } },
      { alias: 'Centersquare', body: { data: [row('Centersquare', 'Centersquare Silicon Valley (SFO1)', 'Santa Clara', 'CA')] } },
    ], g);
    expect(m.rows.length).toBe(1);
  });
  it('the caller limit holds', () => {
    expect(mergeGroupRows(bodies, g, { limit: 1 }).rows.length).toBe(1);
  });
});

describe('searchOperatorGroup', () => {
  it('searches each filed name with the same filters and restates the preview note for the merged rows', async () => {
    const seen = [];
    const g = operatorGroupFor('Csquare');
    const out = await searchOperatorGroup(g, { state: 'CO' }, async (p) => {
      seen.push(p);
      if (p.operator === 'Centersquare') return { data: [row('Centersquare', 'Centersquare Denver (DEN1)', 'Highlands Ranch', 'CO')], pagination: { total: 1 }, note: 'Preview: showing 1 of 1 matching facilities.' };
      if (p.operator === 'Evoque') return { data: [row('Evoque', 'Evoque Denver 1', 'Denver', 'CO')], pagination: { total: 1 } };
      return { data: [], pagination: { total: 0 }, note: 'Preview: showing 0 of 0 matching facilities.' };
    });
    expect(seen.map((p) => p.operator).sort()).toEqual(['Centersquare', 'Csquare', 'Cyxtera', 'Evoque']);
    expect(seen.every((p) => p.state === 'CO')).toBe(true);
    expect(out.data.map((r) => r.name)).toEqual(['Centersquare Denver (DEN1)', 'Evoque Denver 1']);
    expect(out.note).toContain('showing 2 of 2');
    expect(typeof out.operator_group.searched_names).toBe('string');
  });
});

describe('operatorInText', () => {
  it('an operator-wide sites question names its operator', () => {
    expect(operatorInText('Which Csquare data centers are in Denver?')).toBe('Csquare');
    expect(operatorInText('Where does Centersquare operate in Texas?')).toBe('Csquare');
    // An operator filed under one name keeps the planner's existing route.
    expect(operatorInText('Equinix sites in Virginia')).toBe(null);
  });
  it('an operator word without a sites ask is not one', () => {
    expect(operatorInText('Is Equinix a good stock?')).toBe(null);
    expect(operatorInText('How much power does Denver have?')).toBe(null);
  });
});

describe('the facility facts line names the operator group', () => {
  it('says whose sites the rows are and the names they are filed under', () => {
    const p = { data: [row('Centersquare', 'Centersquare Denver (DEN1)', 'Highlands Ranch', 'CO')],
      operator_group: { display: 'Csquare', rows_filed_as: { Centersquare: 1 } } };
    const f = searchFacilitiesFacts(p, { operator: 'Csquare', state: 'CO' });
    expect(f[0].text).toMatch(/^Csquare sites \(one operator; these rows are filed under Centersquare\): /);
  });
  it('a search with no group is unchanged', () => {
    const f = searchFacilitiesFacts({ data: [row('Equinix', 'Equinix DE1', 'Englewood', 'CO')] }, { state: 'CO' });
    expect(f[0].text).not.toMatch(/one operator/);
  });
});

describe('planner: an operator in a market routes to that operator\'s sites', async () => {
  process.env.DCHUB_NO_LISTEN = '1';
  const { _planQuery } = await import('../server.mjs');
  it('"Which Csquare data centers are in Denver?" searches operator Csquare in CO and reads the Denver DCPI', () => {
    const p = _planQuery('Which Csquare data centers are in Denver?', {});
    expect(p.intent_class).toBe('facility_search');
    const s1 = p.recommended_sequence[0];
    expect(s1.tool).toBe('search_facilities');
    expect(s1.args_hint).toMatchObject({ operator: 'Csquare', state: 'CO' });
    expect(s1.args_hint.query).toBeUndefined();
    expect(p.recommended_sequence.some((s) => s.tool === 'get_market_dcpi_rank' && s.args_hint.market_slug === 'denver')).toBe(true);
  });
  it('a named single facility keeps its own route', () => {
    const p = _planQuery('Give me the details for QTS Atlanta Metro data center', {});
    expect(p.recommended_sequence[0].args_hint.operator).toBeUndefined();
  });
});
