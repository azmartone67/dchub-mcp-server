// Grok recheck of #546 (2026-12-03): NEW 3, NEW 5, STILL OPEN 7. Shapes are the live ones of that day: a caller who gets the
// FULL analyze_site report has overall_score and market_verdict, and no verdict field.
import { describe, it, expect } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { siteVerdictOf } from '../lib/plan-step-facts.mjs';
import { siteScreenFacts } from '../lib/site-screen-facts.mjs';
import { HOLD_NOTE, withKeylessHeldVerdicts } from '../lib/dcpi-hold-verdicts.mjs';
import { _planQuery } from '../server.mjs';

const ex = (step, tool, args, result, status = 'executed') => ({ step, tool, args, status, result });
const L1 = 'Screen a 100 MW data center site at 39.0438,-77.4874 for power, flood, water and permitting';
const PT = { lat: 39.0438, lon: -77.4874 };
const FULL = { ok: true, success: true, overall_score: 82.6, interpretation: 'Challenging site', interpretation_capped: true,
  scores: { power_infrastructure: 96.4 }, market_verdict: { available: true, market: 'Ashburn', verdict: 'AVOID', as_of: '2026-12-02' } };
const COMP = { ok: true, verdict: 'BUILD', composite_score: 74.9, coverage_ratio: '3/5' };
const RISK = { location: { county: 'Loudoun', state: 'Virginia' }, hazards: { 'Riverine Flooding': 'Relatively Moderate' }, flood_zone_at_point: { status: 'measured', zone: 'X' } };
const PAUSE = { class: 'moratorium', stage: 'enacted', scope: 'local', state: 'VA', jurisdiction: 'Loudoun County', effective_date: '2026-11-17',
  as_of: '2026-11-18', as_of_basis: 'source_publish_date', title: 'Loudoun Supervisors Approve 12-Month Data Center Pause', latitude: 39.09846, longitude: -77.6705 };
const permit = (r = [PAUSE]) => ex(5, 'get_permitting_intel', { state: 'VA', class: 'moratorium' }, { records: r, count: r.length });
const ans = (steps) => buildIntentAnswer({ intent: L1, intent_class: 'site_analysis', requested_mw: 100 }, steps);

describe('NEW 3: the L1 lead', () => {
  it('a full site report gives a verdict, the pause, the market and the composite score, in that order', () => {
    const a = ans([ex(1, 'analyze_site', PT, FULL), ex(2, 'get_composite_site_score', PT, COMP), ex(3, 'get_disaster_risk', PT, RISK), permit()]);
    const at = ['site verdict BUILD on power at 39.0438, -77.4874', 'overall score 82.6/100', 'County pause: Loudoun County', 'in effect since 2026-11-17',
      'Market: Ashburn DCPI AVOID (as of 2026-12-02)', 'Composite site score: 74.9/100, BUILD (3/5 factors scored)', 'Flood:'].map((s) => a.headline.indexOf(s));
    expect(at).toEqual([...at].sort((x, y) => x - y));
    expect(at[0]).toBeGreaterThan(0);
    expect(a.verdict).toMatchObject({ value: 'BUILD', scope: 'site' });
    expect(JSON.stringify(a)).not.toMatch(/verdict was produced|No BUILD\/CAUTION\/AVOID|No DCPI market verdict/);
  });
  it('a preview composite shows its band and no number', () => {
    const a = ans([ex(1, 'analyze_site', PT, { site_teaser: { verdict: 'BUILD' } }), ex(2, 'get_composite_site_score', PT, { error: 'full_access_required', site_teaser: { verdict: 'BUILD' } }, 'gated_preview'),
      ex(3, 'get_disaster_risk', PT, RISK), permit()]);
    expect(a.headline).toContain('Composite site score: BUILD band (the number is not in this preview).');
  });
  it('analyze_site timed out: the composite band leads; both out: says which read is missing, and the pause still leads', () => {
    const out = ex(1, 'analyze_site', PT, null, 'timed_out');
    const one = ans([out, ex(2, 'get_composite_site_score', PT, COMP), ex(3, 'get_disaster_risk', PT, RISK), permit()]);
    expect(one.headline).toContain('site verdict BUILD on power at 39.0438, -77.4874 (get_composite_site_score, site-level)');
    const none = ans([out, ex(2, 'get_composite_site_score', PT, null, 'timed_out'), ex(3, 'get_disaster_risk', PT, RISK), permit()]);
    expect(none.headline).toContain('the site verdict was not read in this run (analyze_site did not answer in time). County pause: Loudoun County');
    expect(none.headline).not.toContain('verdict was produced');
    expect(none.not_established.join(' ')).toContain('get_composite_site_score did not answer in time');
  });
  it('bands match the preview teaser; an error or an unscored report has none', () => {
    const v = (s) => (siteVerdictOf({ overall_score: s }) || {}).verdict;
    expect([70, 69.9, 45, 44.9].map(v)).toEqual(['BUILD', 'CAUTION', 'CAUTION', 'AVOID']);
    for (const p of [{ overall_score: null }, {}, { overall_score: 80, success: false }, { overall_score: 80, error: 'x' }]) expect(siteVerdictOf(p)).toBeNull();
  });
  it('no hazard read: the county comes from the full report, else a pause beside the point leads without claiming the site is inside', () => {
    const m = (steps) => (siteScreenFacts(steps, null, L1) || {}).moratorium;
    expect(m([ex(1, 'analyze_site', PT, { ...FULL, site_context: { hazards: { county: 'Loudoun' } } }), permit()])).toContain('confirm its scope and end date with the county');
    const near = m([ex(1, 'analyze_site', PT, FULL), permit()]);
    expect(near).toMatch(/^County pause: Loudoun County .*in effect since 2026-11-17.*record point is 17 km from the site.*confirm whether the site is inside\.$/);
    expect(m([ex(1, 'analyze_site', { lat: 37.5, lon: -77.4 }, FULL), permit()])).toBeUndefined();
    expect(m([ex(1, 'analyze_site', PT, { ...FULL, site_context: { hazards: { county: 'Fairfax' } } }), permit()])).toBeUndefined();
    expect(m([ex(1, 'analyze_site', PT, FULL), permit([{ ...PAUSE, stage: 'proposed' }])])).toBeUndefined();
  });
});

describe('a held market in the new lead line', () => {
  it('keyless: the market verdict and the label it caps are dropped; the site read and the composite stay', () => {
    const pt = { lat: 32.78, lon: -96.8 };
    const a = buildIntentAnswer({ intent: 'Screen a 50 MW data center site at 32.78,-96.80 for power and flood', intent_class: 'site_analysis', requested_mw: 50 }, [
      ex(1, 'analyze_site', pt, { ...FULL, market_verdict: { available: true, market: 'Dallas', verdict: 'AVOID', as_of: '2026-12-02' } }), ex(2, 'get_composite_site_score', pt, COMP)]);
    expect(JSON.stringify(a)).toContain('Dallas DCPI AVOID');   // non-vacuous
    process.env.DCHUB_DCPI_HOLD_KEYLESS = '1';
    try {
      const out = JSON.stringify(withKeylessHeldVerdicts({ structuredContent: { intent_answer: a } }, { keyless: true }).structuredContent.intent_answer);
      expect(out).not.toMatch(/AVOID|Challenging/);
      expect(out).toContain('Composite site score: 74.9/100');
    } finally { delete process.env.DCHUB_DCPI_HOLD_KEYLESS; }
  });
});

describe('NEW 5: an availability ask for colocation reads Capacity Source', () => {
  const tools = (q) => _planQuery(q, {}).recommended_sequence.map((s) => s.tool);
  it('runs source_capacity last, inside the default six steps', () => {
    for (const q of ['What colocation is available right now in Atlanta for 5 MW?', 'What colocation is available right now in Atlanta?']) {
      const t = tools(q);
      expect(t.at(-1), q).toBe('source_capacity');
      expect(t.length, q).toBeLessThanOrEqual(6);
    }
    expect(_planQuery('What colocation is available right now in Atlanta for 5 MW?', {}).recommended_sequence.at(-1).args_hint).toMatchObject({ state: 'GA', min_mw: 5 });
  });
  it('a plain colocation question and a two-facility compare do not', () => {
    expect(tools('Colocation options in Atlanta')).not.toContain('source_capacity');
    expect(tools('Compare Equinix DA11 Dallas and Digital Realty DFW for colocation: available power')).not.toContain('source_capacity');
  });
});

it('STILL OPEN 7: the hold note carries no id', () => { expect(HOLD_NOTE).not.toMatch(/#|\d/); });
