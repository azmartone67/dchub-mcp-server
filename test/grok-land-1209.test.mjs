// Grok daily MCP leadership iteration 2026-12-09 (LAND rotation): NEW 1 (WECC queue step), NEW 2 (MW floor
// drops rows with no published MW; shown vs named count), NEW 4 (Loudoun listed twice).
import { describe, it, expect } from 'vitest';
import { _canvasFinalistIsos } from '../server.mjs';
import { noRtoReason } from '../lib/cross-domain-answer.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { collapseByJurisdiction, jurKey } from '../lib/permitting-answer.mjs';

describe('NEW 1: a WECC or SERC pick mints no iso and says why', () => {
  const shortlist = { shortlist: [
    { market: 'North Kansas City', state: 'MO', iso: 'SPP' },
    { market: 'La Vista', state: 'NE', iso: 'SPP' },
    { market: 'Aurora', state: 'CO', iso: 'WECC' },
    { market: 'Atlanta', state: 'GA', iso: 'SERC' },
  ] };
  it('the shortlist mints only queue-publishing ISOs', () => {
    expect(_canvasFinalistIsos(shortlist, 4)).toEqual(['SPP']);
  });
  it('an all-WECC shortlist mints an empty list (not null), so the generic harvest cannot mint WECC', () => {
    expect(_canvasFinalistIsos({ shortlist: [{ market: 'Aurora', state: 'CO', iso: 'WECC' }] })).toEqual([]);
  });
  it('the no-RTO line names the reliability region and the state queue slice (in words, daily lead 2026-12-11)', () => {
    const t = noRtoReason({ iso: 'WECC', state: 'CO' });
    expect(t).toMatch(/^WECC is a reliability region with no ISO queue feed in DC Hub/);
    expect(t).toContain('the CO queue slice was not read in this run');
    expect(t).not.toMatch(/balancing authority|get_grid_data/);
  });
  it('a utility balancing authority keeps its own line', () => {
    expect(noRtoReason({ iso: 'PACE', state: 'WY' })).toMatch(/^PACE is a utility balancing authority/);
  });
});

describe('NEW 2: rows left out for no published MW are counted, and unnamed shown rows are said', () => {
  const rows = [
    { name: 'Vantage Virginia Expansion', operator: 'Vantage', city: 'Ashburn', state: 'VA', as_of: '2026-03-30', power_mw: 15 },
    { name: 'CloudHQ Ashburn VA-5', operator: 'CloudHQ', city: 'Ashburn', state: 'VA', as_of: '2026-03-30', power_mw: 150 },
  ];
  it('says how many rows the MW floor left out', () => {
    const p = { success: true, data: rows, total_matching: 2, mw_unpublished_excluded: 7 };
    const [f] = factsFromStep('search_facilities', p, { city: 'Ashburn', state: 'VA', min_capacity_mw: 0.5 });
    expect(f.text).toContain('7 more matching rows have no published MW, so the MW floor left them out');
  });
  it('says nothing extra when none was left out', () => {
    const p = { success: true, data: rows, total_matching: 2 };
    const [f] = factsFromStep('search_facilities', p, { city: 'Ashburn', state: 'VA' });
    expect(f.text).not.toMatch(/no published MW|not named here/);
  });
});

describe('NEW 4: one jurisdiction filed two ways is one line', () => {
  it('a trailing state is the state, not part of the name', () => {
    expect(jurKey({ jurisdiction: 'Loudoun County, VA' })).toBe(jurKey({ jurisdiction: 'Loudoun County', state: 'VA' }));
    expect(jurKey({ jurisdiction: 'Loudoun County, Virginia', state: 'VA' })).toBe('loudoun county|VA');
  });
  it('County is kept: Fairfax County and the City of Fairfax stay apart', () => {
    expect(jurKey({ jurisdiction: 'Fairfax County', state: 'VA' })).not.toBe(jurKey({ jurisdiction: 'City of Fairfax', state: 'VA' }));
  });
  it('a different state in the suffix is not taken as the state', () => {
    expect(jurKey({ jurisdiction: 'Washington, PA', state: 'PA' })).toBe('washington|PA');
    expect(jurKey({ jurisdiction: 'Columbia, MO', state: 'SC' })).toBe('columbia mo|SC');
  });
  it('the two Loudoun records collapse to one', () => {
    const out = collapseByJurisdiction([
      { jurisdiction: 'Loudoun County', state: 'VA', stage: 'enacted', effective_date: '2026-11-17', as_of: '2026-11-18' },
      { jurisdiction: 'Loudoun County, VA', stage: 'enacted', effective_date: '2026-11-17', as_of: '2026-11-17' },
      { jurisdiction: 'Suffolk', state: 'VA', stage: 'enacted', as_of: '2026-10-23' },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].records_merged).toBe(2);
  });
});
