// Grok 2026-12-03 (planner 5.74): the enacted county pause reaches a site screen whatever words the question used.
import { describe, it, expect } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { _planQuery } from '../server.mjs';

const PT = { lat: 39.0438, lon: -77.4874 };
const plan = (q, c = {}) => _planQuery(q, c);
const permit = (p) => p.recommended_sequence.filter((s) => s.tool === 'get_permitting_intel');
const ex = (step, tool, args, result, status = 'executed') => ({ step, tool, args, status, result });

describe('the moratorium read', () => {
  it('joins every US site screen at a point, scoped to the point\'s own state', () => {
    for (const [q, c] of [['Screen 39.0438,-77.4874 for a 100 MW data center', {}], ['Is 39.0438,-77.4874 in Loudoun County a good site for a 100 MW data center?', {}],
      ['Screen a 100 MW data center site for power, flood, water and permitting', PT], ['Screen a 100 MW data center site', PT]]) {
      const p = plan(q, c);
      expect(p.intent_class, q).toBe('site_analysis');
      expect(permit(p).map((s) => s.args_hint), q).toEqual([{ state: '<site_state from get_disaster_risk or get_water_risk>', class: 'moratorium' }]);
      const n = p.recommended_sequence.filter((s) => ['get_disaster_risk', 'get_water_risk'].includes(s.tool)).map((s) => s.step);
      expect(permit(p)[0].depends_on, q).toEqual(n);
      expect(p.recommended_sequence.length, q).toBeLessThanOrEqual(8);
    }
  });
  it('adds nothing for a point outside the US, and never a second read', () => {
    expect(permit(plan('Analyze the site at 51.5,-0.12 for 20 MW'))).toEqual([]);
    expect(permit(plan('Screen a 100 MW data center site at 39.0438,-77.4874 for power and permitting'))).toHaveLength(1);
  });
  it('a hazard question with a point argument stays a hazard question', () => {
    expect(plan('what is the flood risk', PT).intent_class).toBe('water_climate');
    expect(plan('water risk and drought at my site', PT).intent_class).toBe('water_climate');
  });
});

describe('the lead', () => {
  const PAUSE = { class: 'moratorium', stage: 'enacted', scope: 'local', state: 'VA', jurisdiction: 'Loudoun County', effective_date: '2026-11-17',
    as_of: '2026-11-18', as_of_basis: 'source_publish_date', title: 'Loudoun Supervisors Approve 12-Month Data Center Pause' };
  const steps = [ex(1, 'analyze_site', PT, { site_teaser: { verdict: 'BUILD' } }),
    ex(3, 'get_disaster_risk', PT, { location: { county: 'Loudoun', state: 'Virginia' }, hazards: {} }),
    ex(5, 'get_permitting_intel', { state: 'VA', class: 'moratorium' }, { records: [PAUSE], count: 1 })];
  const q = 'Is 39.0438,-77.4874 in Loudoun County a good site for a 100 MW data center?';
  const ans = (s) => buildIntentAnswer({ intent: q, intent_class: 'site_analysis', requested_mw: 100 }, s);
  it('"Is <point> in <county> a good site" leads with the site verdict and the pause, not a market that was never read', () => {
    const h = ans(steps).headline;
    expect(h).toContain('site verdict BUILD on power at 39.0438, -77.4874');
    expect(h).toContain('County pause: Loudoun County has an enacted data-center moratorium, in effect since 2026-11-17');
    expect(h).not.toContain('not DCPI-checked');
  });
  it('a market read in the run keeps the market check', () => {
    expect(ans([...steps, ex(6, 'get_market_dcpi_rank', { market_slug: 'ashburn' }, { market_slug: 'ashburn', verdict: 'AVOID' })]).kind).toBe('market_check');
  });
});
