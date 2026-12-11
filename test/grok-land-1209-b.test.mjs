// Grok LAND daily 2026-12-09, items 7 and 8 (picked up 12-10 after the sweep session's request).
//   7: L2 (100 MW near Columbus, OH) named no power plant and no county queue figure.
//   8: the xd-a shortlist picks carried DCPI scores and pipeline counts, never a MW line or a reason for none.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import { factsFromStep, queueCountyClause } from '../lib/plan-step-facts.mjs';
import { dcPowerPlaceSequence, plantsAsk } from '../lib/dc-power-place.mjs';
import { buildCrossDomainAnswer } from '../lib/cross-domain-answer.mjs';

const OH_QUEUE = { count_total_matching: 175, filters_applied: { iso: 'PJM', state: 'OH', status: 'active' },
  freshness_by_iso: { PJM: { source_as_of: '2026-12-09' } },
  summary: { by_iso: { PJM: 175 }, by_fuel_class: { 'firm/baseload-capable': 59, intermittent: 116 },
    requests_by_county: { counties: 60, unplaced_requests: 1,
      top: [{ county: 'Licking', requests: 8, mw: null }, { county: 'Franklin', requests: 5, mw: null }, { county: 'Allen', requests: 3, mw: null }] } } };

describe('item 7: the OH queue slice names its top counties', () => {
  it('keyless (MW withheld): counts only', () => {
    const [f] = factsFromStep('get_refined_queue', OH_QUEUE, { iso: 'PJM', state: 'OH' });
    expect(f.text).toContain('175 active generation requests (59 firm or baseload-capable); most requests by county: Licking County 8, Franklin County 5, Allen County 3 (of 60 counties)');
  });
  it('with MW served, the MW is said', () => {
    const p = JSON.parse(JSON.stringify(OH_QUEUE));
    p.summary.requests_by_county.top[0].mw = 1904;
    expect(queueCountyClause(p)).toContain('Licking County 8 (1,904 MW)');
  });
  it('no block: no clause', () => {
    expect(queueCountyClause({ summary: {} })).toBe('');
  });
});

describe('item 7: the area read names the nearest EIA-860 plants', () => {
  const INF = { counts: { discovered_power_plants: 53, gas_pipelines: 49, substations: 409, transmission_lines_eia: 138 },
    filter: { lat: 39.9612, lon: -82.9988, radius_km: 40 },
    nearest: { power_plants: { items: [
      { name: 'Dodge Park Engine No 1', energy_source: 'petroleum', capacity_mw: null, distance_km: 1.66 },
      { name: '3100 Valleyview Drive', energy_source: 'solar', capacity_mw: 2.5, distance_km: 2.63 }] } } };
  it('names them with fuel, MW where served and distance', () => {
    const [f] = factsFromStep('get_infrastructure', INF, { lat: 39.9612, lon: -82.9988, radius_km: 40 });
    expect(f.text).toContain('nearest EIA-860 plants: Dodge Park Engine No 1 (petroleum, 1.66 km); 3100 Valleyview Drive (solar, 2.5 MW, 2.63 km)');
  });
  it('a plants or substations ask at a point adds the infrastructure step', () => {
    expect(plantsAsk('substations, fiber, gas and power plants near Columbus')).toBe(true);
    expect(plantsAsk('how soon can 100 MW get power in Columbus')).toBe(false);
    const seq = dcPowerPlaceSequence({ mw: 100, coords: { lat: 39.9612, lon: -82.9988 } }, { state: 'OH', iso: 'PJM', label: 'Columbus' }, null,
      'Find land for a 100 MW data center near Columbus, Ohio: substations, fiber, gas and power plants');
    expect(seq.find((s) => s.tool === 'get_infrastructure')).toMatchObject({ args_hint: { radius_km: 40 } });
  });
});

describe('item 8: every xd-a pick gets a MW line or the reason', () => {
  const FX = JSON.parse(fs.readFileSync(new URL('./fixtures/bench3-capacity-grid-1129.json', import.meta.url), 'utf8')).cases;
  const ans = () => buildCrossDomainAnswer({ intent: FX.x01_anon.intent, intent_class: 'capacity_grid', requested_mw: 50, deadline_months: 24 },
    FX.x01_anon.executed, null);
  afterEach(() => { delete process.env.DCHUB_XD_PICK_MW_LINE; });
  it('one line naming each pick with its MW figure or why there is none', () => {
    const line = ans().evidence.find((x) => x.startsWith('Megawatts per pick: '));
    expect(line).toBeTruthy();
    const picks = line.replace(/^Megawatts per pick: /, '').split('. No pick')[0].split('; ');
    expect(picks.length).toBeGreaterThanOrEqual(3);
    for (const p of picks) expect(p).toMatch(/\((?:[A-Z]{2}-wide \d{4} firm supply [\d,.]+ MW|[A-Z]{2} firm-supply MW withheld at this access level|[A-Z]{2} firm-supply MW not served for this state|[A-Z]{2} firm supply not read in this run)\)$/);
  });
  it('kill switch', () => {
    process.env.DCHUB_XD_PICK_MW_LINE = '0';
    expect(ans().evidence.some((x) => x.startsWith('Megawatts per pick'))).toBe(false);
  });
});
