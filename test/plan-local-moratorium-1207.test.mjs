// plan-local-moratorium-1207.test.mjs — Grok QA 2026-12-07 (P2), pure functions, no network.
//
// Live: execute_plan "150 MW near Salt Lake City within 24 months" said "within the 24-month deadline" and never named
// the Salt Lake City 180-day moratorium its own analyze_site step carried (site_context.permitting.moratorium).
import { describe, it, expect } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { planLeadText, PLAN_LEAD_MAX } from '../lib/plan-lead-text.mjs';
import { moratoriumLength, moratoriumEnd, moratoriumRiskLine, stepMoratorium, placeAfterLead }
  from '../lib/plan-local-moratorium.mjs';

const Q = '150 MW near Salt Lake City within 24 months';
const NOW = Date.parse('2026-12-07T19:00:00Z');
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const SLC = { distance_km: 0.2, effective_date: '2026-11', jurisdiction: 'Salt Lake City', scope: 'local',
  source_url: 'https://www.abc4.com/video/salt-lake-city-approves-180-day-moratorium-on-data-centers/12382043/',
  state: 'UT', title: 'Salt Lake City approves 180-day moratorium on data centers' };
const dcpi = ex(3, 'get_market_dcpi_rank', { market_slug: 'salt-lake-city-ut' },
  { market_slug: 'salt-lake-city', verdict: 'CAUTION', composite_score: 46.6, time_to_power_months: 19.4,
    computed_at: '2026-12-07T15:00:00Z' });
const site = (mor) => ex(4, 'analyze_site', { lat: 40.75848, lon: -111.88814, capacity_mw: 150 },
  { ok: true, overall_score: 76.8, site_context: { permitting: { available: true, moratorium: mor } } });
const ctx = { intent: Q, intent_class: 'capacity_search', requested_mw: 150, deadline_months: 24,
  named_markets: ['salt-lake-city'], state: 'UT', states: ['UT'], constraint_iso: ['WECC'] };

describe('the record says how long the pause is', () => {
  it('reads days, months and years from the title', () => {
    expect(moratoriumLength('Salt Lake City approves 180-day moratorium')).toEqual({ days: 180 });
    expect(moratoriumLength('a 6-month pause')).toEqual({ months: 6 });
    expect(moratoriumLength('one-year moratorium on new data centers')).toEqual({ months: 12 });
    expect(moratoriumLength('moratorium on data centers')).toBeNull();
  });
  it('a month-only start gives an approximate end, a dated one an exact end', () => {
    expect(moratoriumEnd('2026-11', { days: 180 })).toBe('about 2027-05');
    expect(moratoriumEnd('2026-11-17', { days: 180 })).toBe('2027-05-16');
    expect(moratoriumEnd('2026-11-17', null)).toBeNull();
  });
});

describe('execute_plan names the moratorium its steps found (P2)', () => {
  it('the SLC plan says the moratorium beside the deadline, with dates and source', () => {
    const ia = buildIntentAnswer(ctx, [dcpi, site(SLC)], null, NOW);
    expect(ia.headline).toContain('DCPI CAUTION (salt-lake-city). Timeline risk: Salt Lake City has an enacted 180-day data-center moratorium from 2026-11 to about 2027-05, inside the 24-month window (abc4.com).');
    const full = ia.evidence[0];
    expect(full).toContain('Timeline risk: Salt Lake City has an enacted 180-day data-center moratorium, effective 2026-11, running to about 2027-05');
    expect(full).toContain(SLC.source_url);
    expect(full).toContain('It counts against the 24-month deadline');
    expect(ia.timeline_risks).toEqual([{ kind: 'moratorium', jurisdiction: 'Salt Lake City', scope: 'local',
      start: '2026-11', end: 'about 2027-05', source_url: SLC.source_url, from_tool: 'analyze_site' }]);
    expect(ia.facts[0].text).toBe(full);
    const lead = planLeadText({ _entity: 'plan_execution', intent: Q, intent_answer: ia, human_message: 'x', executed: [],
      fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-12-07\nENTITY: Salt Lake City (market)\nSUMMARY: DCPI 46.6/100 | Verdict: CAUTION' });
    expect(lead.length).toBeLessThanOrEqual(PLAN_LEAD_MAX);
    expect(lead).toContain('Timeline risk: Salt Lake City');
  });

  it('no moratorium: the answer is exactly what it was', () => {
    const a = buildIntentAnswer(ctx, [dcpi, site(null)], null, NOW);
    const b = buildIntentAnswer(ctx, [dcpi], null, NOW);
    expect(a.headline).not.toContain('Timeline risk');
    expect(a.timeline_risks).toBeUndefined();
    expect(a.headline).toBe(b.headline);
  });

  it('a find_sites area the moratorium covers is counted', () => {
    const fs = { candidates: [{ moratorium: { ...SLC, grain: 'site', applies: true } }, { moratorium: null }] };
    const m = stepMoratorium('find_sites', fs);
    expect(m.candidates_covered).toBe(1);
    expect(moratoriumRiskLine(m, 24)).toContain('It covers 1 of the 2 areas returned.');
  });

  it('a statewide moratorium says so; no deadline asked drops the deadline clause', () => {
    const line = moratoriumRiskLine({ ...SLC, scope: 'statewide', jurisdiction: 'Utah', via: 'analyze_site' }, null);
    expect(line).toContain('Utah has an enacted statewide 180-day data-center moratorium');
    expect(line).not.toContain('deadline');
  });

  it('the short line follows the first sentence; with none it goes at the end', () => {
    expect(placeAfterLead('Lead (x). B.', 'R.')).toBe('Lead (x). R. B.');
    expect(placeAfterLead('no stop', 'R.')).toBe('no stop R.');
});
});
