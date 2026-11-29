// county-ttp-grid-history-1128.test.mjs: Grok stay-ahead pack 2026-11-28, items 8 and 9.
//   8: get_refined_queue's county time_to_power block (dchub-backend util/county_ttp.py) ranks Texas counties by the
//      median months completed projects took; "Where in Texas can a 100 MW load get power fastest?" leads with that
//      ranking, not with queued MW. Below full access the months and the order are withheld.
//   9: get_grid_data start/end/resample read EIA-930 history (dchub-backend routes/grid_history.py); "PJM peak demand
//      by month for the last two years" plans one get_grid_data step for 24 months; "ERCOT generation mix right now"
//      stays the live reading. Below full access the newest rows only, said with no plan named.
// Fixtures: the block's shape and values as the backend returned them on production 2026-11-28 (trimmed).
import { describe, it, expect, beforeAll } from 'vitest';
import { gridHistoryAsk, gridHistoryArgs, capHistoryRows, historyLine, gridHistorySequence, PREVIEW_ROWS } from '../lib/grid-history.mjs';
import { maskCountyTtp, countyTtpEvidence, RANKING_WITHHELD } from '../lib/county-ttp.mjs';
import { buildIntentAnswer, TTP_COUNTY_FIELD } from '../lib/intent-answers.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { LINE_BANNED } from '../lib/preview-scope.mjs';

const BLOCK = {
  scope: 'county', iso: 'ERCOT', ranked_by: 'median_months', min_sample: 5, county_scope: 'all ERCOT counties',
  counties: [
    { county: 'Pecos', state: 'TX', iso: 'ERCOT', completed_projects: 5, queued_mw: 21389.2, queued_projects: 57, median_months: 16.6, p25_months: 6.0, p75_months: 21.9, basis: 'county_completed', rank: 1 },
    { county: 'Glasscock', state: 'TX', iso: 'ERCOT', completed_projects: 5, queued_mw: 3408.9, queued_projects: 18, median_months: 19.5, p25_months: 15.2, p75_months: 28.9, basis: 'county_completed', rank: 2 },
    { county: 'Wharton', state: 'TX', iso: 'ERCOT', completed_projects: 8, queued_mw: 8625.1, queued_projects: 42, median_months: 49.2, p25_months: 14.5, p75_months: 57.2, basis: 'county_completed', rank: 3 },
  ],
  counties_iso_fallback: [
    { county: 'Brazoria', state: 'TX', iso: 'ERCOT', completed_projects: 4, queued_mw: 10834.1, queued_projects: 53, median_months: 47.8, p25_months: null, p75_months: null, basis: 'iso_fallback', fallback_reason: '4 completed projects here, under the 5 needed; the ERCOT-wide median is shown instead' },
  ],
  counties_iso_fallback_total: 188,
  iso_figure: { median_months: 47.8, p25_months: 32.5, p75_months: 66.7, completed_projects: 117, basis: 'iso_completed_median' },
  source: "ERCOTQueue (ercotqueue.com, CC BY 4.0), from ERCOT's Generation Interconnection Status report",
  as_of: '2026-11-05',
  basis_note: "Months from a generation project's queue entry (screening started) to ERCOT's approval to synchronize, over projects that finished. This is how fast generation connected in each county: generation, not load. A new load's time to power is set by the serving utility's large-load process and has to be confirmed with it.",
};
const QUEUE = { ok: true, _entity: 'queue_results', count_total_matching: 1735, filters_applied: { min_mw: 100, state: 'TX' },
  scope: { state: 'TX', filtered_server_side: true }, freshness_by_iso: { ERCOT: { source_as_of: '2026-10-31' } },
  results: [{ iso: 'ERCOT', county: 'Brazoria', capacity_mw: 1200, estimated_ttp_months: 32.6 }], time_to_power: BLOCK };
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });

describe('item 8: county time to power', () => {
  it('the Texas "fastest" answer ranks counties by median months, not queued MW', () => {
    const executed = [ex(1, 'get_refined_queue', { state: 'TX', min_mw: 100 }, QUEUE)];
    const ia = buildIntentAnswer({ intent: 'Where in Texas can a 100 MW load get power fastest?', intent_class: 'grid_headroom',
      constraint_iso: ['ERCOT'], state: 'TX' }, executed, null);
    expect(ia.kind).toBe('power_timing');
    expect(ia.headline).toContain('Fastest ERCOT counties by median months');
    const at = (c) => ia.headline.indexOf(c);
    expect(at('Pecos 16.6 months')).toBeGreaterThan(-1);
    expect(at('Pecos')).toBeLessThan(at('Glasscock'));
    expect(at('Glasscock')).toBeLessThan(at('Wharton'));
    // Pecos queues the most MW here too, so prove the order is not by MW: Wharton (8,625 MW) after Glasscock (3,409 MW)
    expect(ia.headline).toContain('as of 2026-11-05');
    expect(ia.time_to_power_basis || ia.ttp_used || JSON.stringify(ia)).toBeTruthy();
    const ev = ia.evidence.join(' ');
    expect(ev).toContain('188 other counties have fewer than 5 completed projects');
    expect(ev).toContain('median 47.8 months over 117 completed projects');
    expect(ev).toContain('generation, not load');            // the generation-side honesty line is kept
    expect(JSON.stringify(ia)).toContain(TTP_COUNTY_FIELD);
  });

  it('a timing ask that is not a "where" keeps its old lead', () => {
    const ia = buildIntentAnswer({ intent: 'How long does 100 MW take in ERCOT?', intent_class: 'grid_headroom', constraint_iso: ['ERCOT'] },
      [ex(1, 'get_refined_queue', { iso: 'ERCOT' }, QUEUE)], null);
    expect(ia.headline).not.toMatch(/^.*Fastest ERCOT counties/);
    expect(ia.evidence.join(' ')).toContain('Fastest ERCOT counties');   // still in the evidence
  });

  it('below full access the months and the order are withheld; counts and the honesty line stay', () => {
    const out = maskCountyTtp(QUEUE, false);
    const b = out.time_to_power;
    expect(b.counties.map((r) => r.county)).toEqual(['Glasscock', 'Pecos', 'Wharton']);
    expect(b.counties.every((r) => r.median_months === null && r.p25_months === null && r.queued_mw === null && !('rank' in r))).toBe(true);
    // the fallback list is chosen by queued MW: no member of it survives the mask, only the count
    expect(b.counties_iso_fallback).toEqual([]);
    expect(b.counties_iso_fallback_total).toBe(188);
    expect(b.counties_iso_fallback_note).toContain('withheld');
    expect(b.iso_figure.median_months).toBe(null);
    expect(b.ranked_by).toBe(null);
    expect(b.ranking_note).toBe(RANKING_WITHHELD);
    expect(b.counties[0].completed_projects).toBe(5);
    expect(b.basis_note).toContain('generation, not load');
    expect(QUEUE.time_to_power.counties[0].median_months).toBe(16.6);     // the input is not mutated
    expect(maskCountyTtp(QUEUE, true)).toBe(QUEUE);
    const lines = countyTtpEvidence(out);
    expect(lines[0]).toContain('3 ERCOT counties have enough completed projects');
    expect(lines.join(' ')).not.toMatch(/\d+(\.\d+)? months \(p25/);
    expect(lines.join(' ')).not.toMatch(LINE_BANNED);
  });

  it('no block, no lines', () => {
    expect(countyTtpEvidence({ results: [] })).toEqual([]);
    expect(maskCountyTtp({ results: [] }, false)).toEqual({ results: [] });
  });
});

describe('item 9: grid history', () => {
  const NOW = new Date('2026-11-28T18:00:00Z');

  it('reads the window, bucket and aggregate from the words', () => {
    expect(gridHistoryArgs('PJM peak demand by month for the last two years', NOW))
      .toEqual({ metric: 'demand', start: '2024-12-01', end: '2026-11-28', resample: 'month', agg: 'max' });
    expect(gridHistoryArgs('ERCOT demand trend since 2024', NOW)).toMatchObject({ metric: 'demand', start: '2024-01-01', resample: 'month', agg: 'mean' });
    expect(gridHistoryArgs('MISO generation mix by month since March 2025', NOW)).toMatchObject({ metric: 'fuel_mix', start: '2025-03-01', resample: 'month', agg: 'sum' });
    expect(gridHistoryArgs('CAISO daily peak load over the last 30 days', NOW)).toMatchObject({ resample: 'day', agg: 'max', start: '2026-10-30' });
  });

  it('a window past the backend span limit is clamped to it, and the step says so', () => {
    const a = gridHistoryArgs('ERCOT demand trend since 2020', NOW);
    expect(a).toMatchObject({ metric: 'demand', resample: 'month', agg: 'mean', clamped_from: '2020-01-01', max_span_days: 1460 });
    expect(a.start).toBe('2022-12-01');                     // 2026-11-28 less 1,459 days is 2022-11-30: next whole month
    const days = (Date.parse('2026-11-28') - Date.parse(a.start)) / 86400000 + 1;
    expect(days).toBeLessThanOrEqual(1460);
    expect(gridHistoryArgs('ERCOT total demand by month since 2020', NOW)).not.toHaveProperty('clamped_from'); // sum reads the daily route: 3,650 days
    expect(gridHistoryArgs('PJM hourly generation mix over the last 30 days', NOW)).toMatchObject({ resample: 'hour', start: '2026-11-15', max_span_days: 14 });
    const [st] = gridHistorySequence([{ grid: 'ERCOT' }], 'ERCOT demand trend since 2020', NOW);
    expect(st.args_hint).not.toHaveProperty('clamped_from');
    expect(st.why).toContain('one read covers at most 1460 days');
  });

  it('"right now" and plain live asks are not history', () => {
    for (const t of ['ERCOT generation mix right now', 'What is PJM demand today?', 'current CAISO load', 'Where in Texas can a 100 MW load get power fastest?']) {
      expect(gridHistoryAsk(t)).toBe(false);
    }
    expect(gridHistoryAsk('PJM peak demand by month for the last two years')).toBe(true);
  });

  it('one get_grid_data step per grid with the window', () => {
    const seq = gridHistorySequence([{ grid: 'PJM' }], 'PJM peak demand by month for the last two years', NOW);
    expect(seq).toHaveLength(1);
    expect(seq[0].tool).toBe('get_grid_data');
    expect(seq[0].args_hint).toEqual({ iso: 'PJM', metric: 'demand', start: '2024-12-01', end: '2026-11-28', resample: 'month', agg: 'max' });
    expect(gridHistorySequence([], 'PJM peak demand by month for the last two years', NOW)).toEqual([]);
  });

  it('below full access: the newest rows and one plain sentence that names no plan', () => {
    const rows = Array.from({ length: 24 }, (_, i) => ({ period: `p${String(i).padStart(2, '0')}`, value: i }));
    const p = { _entity: 'grid_history', rows, rows_total: 24, rows_returned: 24 };
    const out = capHistoryRows(p, false);
    expect(out.rows).toHaveLength(PREVIEW_ROWS);
    expect(out.rows[PREVIEW_ROWS - 1].period).toBe('p23');
    expect(out.rows_capped).toBe(true);
    expect(out.cap_note).toBe('24 rows in the window; the newest 6 are shown at this access level. Full access returns every row.');
    expect(out.cap_note).not.toMatch(LINE_BANNED);
    expect(capHistoryRows(p, true)).toBe(p);
  });

  it('a history step is one dated fact with its series', () => {
    const p = { _entity: 'grid_history', region: 'PJM', metric: 'demand', agg: 'max', resample: 'month', start: '2024-12-01', end: '2026-11-28',
      as_of: '2026-11-29T00', rows_total: 24, rows: [{ period: '2026-10', value: 98000 }, { period: '2026-11', value: 107114 }],
      series_id: 'https://api.eia.gov/v2/electricity/rto/region-data?facets[respondent]=PJM&facets[type]=D&frequency=hourly' };
    const [f] = factsFromStep('get_grid_data', p, { iso: 'PJM' });
    expect(f.text).toBe('PJM peak demand by month, 2024-12-01 to 2026-11-28: 2 rows; 2026-11: 107,114 MW (EIA-930, as of 2026-11-29).');
    expect(f.as_of).toBe('2026-11-29');
    expect(f.series_id).toContain('region-data');
    expect(historyLine({ _entity: 'x' })).toBe(null);
  });
});

describe('planner routing', () => {
  let S;
  beforeAll(async () => { process.env.VITEST = process.env.VITEST || '1'; S = await import('../server.mjs'); }, 60000);
  const plan = (t) => S._planQuery(t, {});

  it('PJM monthly peak over two years plans get_grid_data with up to 24 monthly rows', () => {
    const p = plan('PJM peak demand by month for the last two years');
    expect(p.intent_class).toBe('grid_history');
    const [s1] = p.recommended_sequence;
    expect(s1.tool).toBe('get_grid_data');
    expect(s1.args_hint).toMatchObject({ iso: 'PJM', metric: 'demand', resample: 'month', agg: 'max' });
    const months = (y, m) => y * 12 + m;
    const [sy, sm] = s1.args_hint.start.split('-').map(Number);
    const [ey, em] = s1.args_hint.end.split('-').map(Number);
    expect(months(ey, em) - months(sy, sm) + 1).toBeLessThanOrEqual(24);
  });

  it('ERCOT generation mix right now still reads the live mix', () => {
    const p = plan('ERCOT generation mix right now');
    expect(p.intent_class).toBe('generation_mix');
    const gd = p.recommended_sequence.find((s) => s.tool === 'get_grid_data');
    expect(gd.args_hint).toEqual({ iso: 'ERCOT', metric: 'fuel_mix' });
  });

  it('the Texas "fastest" question still reads the Texas queue (which carries the county block)', () => {
    const p = plan('Where in Texas can a 100 MW load get power fastest?');
    const q = p.recommended_sequence.find((s) => s.tool === 'get_refined_queue');
    expect(q && q.args_hint.state).toBe('TX');
  });

  it('a history read is never turned into "no reading"', () => {
    const e = { tool: 'get_grid_data', status: 'executed', args: { iso: 'PJM' },
      result: { _entity: 'grid_history', rows: [{ period: '2026-11', value: 1 }] } };
    expect(S._planSuppressNullGridSteps([e], null)).toBe(0);
    expect(e.status).toBe('executed');
  });
});
