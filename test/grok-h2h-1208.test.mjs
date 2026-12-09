// Grok head-to-heads 2026-12-08 (coloprice item 5; buildability items 8, 9, 10).
import { describe, it, expect } from 'vitest';
import { buildHazardAnswer } from '../lib/hazard-answer.mjs';
import { buildPlanFactHeader, hazardFactDates } from '../lib/plan-fact-header.mjs';
import { siteScopeGuide } from '../lib/site-scope-guide.mjs';
import { servingGridQueue } from '../lib/state-queue-coverage.mjs';
import { scrubText } from '../lib/dcpi-hold-verdicts.mjs';

const hazardSteps = () => {
  const args = { lat: 39.01649, lon: -77.45908, state: 'VA' };
  return [
    { step: 1, tool: 'get_water_risk', status: 'executed', args,
      result: { state: 'VA', dominant_severity: 'Moderate (D1)', latest_week: { date: '2026-12-01' } } },
    { step: 2, tool: 'get_climate_intel', status: 'executed', args: { lat: 39.01649, lon: -77.45908 },
      result: { climate_normals_noaa: { status: 'available', reference_station: { name: 'WASHINGTON DULLES INTL AP', distance_km: 9.1 },
        cooling_design_metrics: { cooling_degree_days_annual: 1586, extreme_max_dry_bulb_f: 101, data_vintage: 2024 } } } },
  ];
};

describe('item 10: the hazard headline names the geocoded address', () => {
  it('names the matched label and the point', () => {
    const place = { query: '21715 Filigree Ct, Ashburn, VA', label: '21715 Filigree Ct, Ashburn, Virginia, 20147', lat: 39.01649, lon: -77.45908, basis: 'address' };
    const a = buildHazardAnswer({ intent_class: 'water_climate', place }, hazardSteps(), null);
    expect(a.headline).toMatch(/^Site at 21715 Filigree Ct, Ashburn, Virginia, 20147 \(matched address; 39\.01649, -77\.45908\)/);
    expect(a.matched_address).toBe('21715 Filigree Ct, Ashburn, Virginia, 20147');
  });
  it('no place: unchanged "Site at <point>"', () => {
    const a = buildHazardAnswer({ intent_class: 'water_climate' }, hazardSteps(), null);
    expect(a.headline).toMatch(/^Site at 39\.01649, -77\.45908: /);
    expect(a.matched_address).toBeUndefined();
  });
});

describe('item 8: a hazard answer dates AS_OF by its newest read, oldest beside it', () => {
  const plan = (facts) => ({
    _entity: 'plan_execution', provenance: { as_of: '2024-12-31' }, executed: [],
    intent_answer: { kind: 'water_climate', as_of: '2024-12-31', facts },
  });
  const facts = [
    { tool: 'get_disaster_risk', as_of: null, text: 'Flood: zone X.' },
    { tool: 'get_water_risk', as_of: '2026-12-01', text: 'Water: D1.' },
    { tool: 'get_climate_intel', as_of: '2024-12-31', text: 'Climate: 1,586 CDD.' },
  ];
  it('hazardFactDates reads newest and oldest', () => {
    expect(hazardFactDates(plan(facts))).toEqual({ newest: '2026-12-01', oldest: '2024-12-31', oldestName: 'climate normals' });
  });
  it('header: AS_OF newest, basis, oldest input named and dated', () => {
    const h = buildPlanFactHeader(plan(facts));
    const line = (typeof h === 'string' ? h : h && (h.text || h.fact_header || '')).split('\n')[0];
    expect(line).toContain('AS_OF: 2026-12-01');
    expect(line).toContain('AS_OF_BASIS: newest dated hazard read');
    expect(line).toContain('OLDEST_INPUT: climate normals');
    expect(line).toContain('OLDEST_INPUT_AS_OF: 2024-12-31');
  });
  it('one dated fact only: AS_OF stays as before', () => {
    const h = buildPlanFactHeader(plan([facts[2]]));
    const line = (typeof h === 'string' ? h : h && (h.text || h.fact_header || '')).split('\n')[0];
    expect(line).toContain('AS_OF: 2024-12-31');
    expect(line).not.toContain('AS_OF_BASIS');
  });
  it('not a hazard answer: no change', () => {
    expect(hazardFactDates({ intent_answer: { kind: 'siting', facts } })).toBeNull();
  });
});

describe('item 9: site and market verdicts that differ name both scopes', () => {
  const G = 'LEAD WITH THE VERDICT — this run returned: Ashburn: AVOID. State that first, before the supporting reads; rest.';
  const ia = { kind: 'siting', verdict: { value: 'BUILD', scope: 'site', subject: '39.0164, -77.4591' } };
  it('prepends the two-scope sentence', () => {
    const g = siteScopeGuide(ia, G);
    expect(g.startsWith('TWO SCOPES — site-level BUILD on power infrastructure at 39.0164, -77.4591; market-level AVOID on the Ashburn Data Center Power Index (DCPI), so lead')).toBe(true);
    expect(g).toContain('so lead with the market-level verdict, then the site-level one');
    expect(g.endsWith(G)).toBe(true);
  });
  it('a held market (Dallas): the keyless scrub leaves no market verdict word behind', () => {
    const G2 = 'LEAD WITH THE VERDICT — this run returned: Dallas: CAUTION (43.9). State that first, before the supporting reads; rest.';
    const out = scrubText(siteScopeGuide({ kind: 'siting', verdict: { value: 'BUILD', scope: 'site', subject: '32.9, -96.9' } }, G2));
    expect(out).not.toMatch(/CAUTION|43\.9/);
  });
  it('same verdict, no site scope, or no lead: unchanged', () => {
    expect(siteScopeGuide({ ...ia, verdict: { ...ia.verdict, value: 'AVOID' } }, G)).toBe(G);
    expect(siteScopeGuide({ ...ia, verdict: { ...ia.verdict, scope: 'market' } }, G)).toBe(G);
    expect(siteScopeGuide(ia, 'Compose the answer.')).toBe('Compose the answer.');
    expect(siteScopeGuide(null, G)).toBe(G);
  });
});

describe('item 5: AZ CAISO rows are left out of a Phoenix read', () => {
  it('says the rows interconnect elsewhere and are left out', () => {
    const r = servingGridQueue('AZ', [{ iso: 'CAISO', active_projects: 26, active_mw: 9000 }], 'WECC');
    expect(r.none).toBe(true);
    expect(r.text).toMatch(/^No interconnection-queue data for the operator serving this market \(WECC: APS \/ SRP \/ TEP\)/);
    expect(r.text).toContain('the AZ projects in DC Hub\'s queue table interconnect to CAISO, not to this operator, and are left out of this read');
    expect(r.text).not.toMatch(/queue rows are CAISO queue rows/);
  });
  it('a partial state keeps naming its part', () => {
    const r = servingGridQueue('NC', [{ iso: 'PJM', active_projects: 32 }], 'SERC');
    expect(r.text).toContain('PJM queue rows, from the part of NC that PJM serves');
  });
});
