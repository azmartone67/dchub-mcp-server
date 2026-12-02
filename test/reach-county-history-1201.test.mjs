// reach-county-history-1201.test.mjs: December plan (reach). County time to power and grid history reachable through
// execute_plan (lib/reach-answers.mjs, lib/grid-history.mjs).
//   Live 2026-12-01: "Which counties in Virginia have the shortest time to power? Rank by county." led "DCPI 23/100"
//   (one market, Culpeper); "PJM demand history for the last 30 days" led "no figure in them could be summarised here".
// Pure tests first, then real server.mjs on a stub backend (no network).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { countyRankAsk, countyRankScope, buildCountyRankAnswer, buildHistoryAnswer } from '../lib/reach-answers.mjs';
import { gridHistoryArgs, historySummary, historyTasteParts, HISTORY_STEP_CEILING_MS, PREVIEW_ROWS } from '../lib/grid-history.mjs';
import { buildFreeDecisionTaste } from '../lib/free-decision-taste.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { LINE_BANNED } from '../lib/preview-scope.mjs';
import { startHarness, fenceNetwork, PRO_KEY } from './helpers/claude-directory-harness.mjs';

const NOW = new Date('2026-12-01T18:00:00Z');
const COUNTY_ASKS = [
  'Which counties in Virginia have the shortest time to power? Rank by county.',
  'Rank Texas counties by time to power',
  'Which Texas counties get power fastest?',
  'county-level time to power in Ohio',
];
const HISTORY_ASKS = [
  'PJM demand history for the last 30 days',
  'Show ERCOT load over the past 3 months',
  'MISO demand by day from 2026-10-01 to 2026-11-30',
];

const BLOCK = {
  scope: 'county', iso: 'ERCOT', ranked_by: 'median_months', min_sample: 5,
  counties: [
    { county: 'Pecos', state: 'TX', completed_projects: 5, queued_mw: 21389.2, median_months: 16.6, p25_months: 6.0, p75_months: 21.9, basis: 'county_completed', rank: 1 },
    { county: 'Glasscock', state: 'TX', completed_projects: 5, queued_mw: 3408.9, median_months: 19.5, p25_months: 15.2, p75_months: 28.9, basis: 'county_completed', rank: 2 },
  ],
  counties_iso_fallback: [], counties_iso_fallback_total: 188,
  iso_figure: { median_months: 47.8, completed_projects: 117 },
  source: "ERCOTQueue (ercotqueue.com, CC BY 4.0), from ERCOT's Generation Interconnection Status report",
  as_of: '2026-11-05', basis_note: 'This is how fast generation connected in each county: generation, not load.',
};
const fresh = (iso, d) => ({ [iso]: { source_as_of: d } });
const TX_FULL = { ok: true, _entity: 'queue_results', count_total_matching: 1761, freshness_by_iso: fresh('ERCOT', '2026-11-30'),
  results: [{ iso: 'ERCOT', county: 'Fisher', estimated_ttp_months: 32.6 }], time_to_power: BLOCK };
const TX_PREVIEW = { ok: true, _entity: 'queue_results', count_total_matching: 1761, freshness_by_iso: fresh('ERCOT', '2026-11-30'),
  ercotqueue: { as_of: '2026-11-05T09:37:37' }, time_to_power: null, _time_to_power_withheld: true,
  results: [{ iso: 'ERCOT', county: 'Fisher', estimated_ttp_months: null, _estimated_ttp_months_withheld: true }] };
const VA_PREVIEW = { ok: true, _entity: 'queue_results', count_total_matching: 312, freshness_by_iso: fresh('PJM', '2026-12-01'),
  results: [{ iso: 'PJM', county: 'Campbell', estimated_ttp_months: null, _estimated_ttp_months_withheld: true },
    { iso: 'PJM', county: 'Campbell', estimated_ttp_months: null, _estimated_ttp_months_withheld: true }] };
const ex = (tool, args, result, status = 'executed') => ({ step: 1, tool, args, status, result });
const ctxC = (intent, state) => ({ intent, intent_class: 'county_ttp', state });

describe('county ranking: routing words', () => {
  it('county-ranking asks are recognised; one named county and unrelated county asks are not', () => {
    for (const t of COUNTY_ASKS) expect(countyRankAsk(t), t).toBe(true);
    for (const t of ['What is the time to power in Loudoun County?', 'Which counties in Virginia have the most data centers?',
      'Which Texas counties have the fastest permitting for data centers?',
      'Rank Texas counties by shortest time to power for a 200 MW load, with DCPI.',
      'PJM demand history for the last 30 days']) expect(countyRankAsk(t), t).toBe(false);
  });
  it('no state named reads Texas and says so; a non-ERCOT grid named is read as that grid', () => {
    expect(countyRankScope({ text: 'Rank counties by time to power' })).toEqual({ state: 'TX', iso: null, defaulted: true });
    expect(countyRankScope({ state: 'VA' })).toEqual({ state: 'VA', iso: null, defaulted: false });
    expect(countyRankScope({ iso: 'PJM' })).toEqual({ state: null, iso: 'PJM', defaulted: false });
  });
});

describe('county ranking: the answer leads with counties', () => {
  it('full access: ranked counties first, each with months, source and as_of', () => {
    const ia = buildCountyRankAnswer(ctxC(COUNTY_ASKS[1], 'TX'), [ex('get_refined_queue', { state: 'TX' }, TX_FULL)], null);
    expect(ia.kind).toBe('county_ttp');
    expect(ia.headline).toMatch(/^County time to power for Texas: Fastest ERCOT counties by median months/);
    expect(ia.headline.indexOf('Pecos 16.6 months')).toBeLessThan(ia.headline.indexOf('Glasscock 19.5 months'));
    expect(ia.headline).toContain('as of 2026-11-05');
    expect(ia.counties[0]).toMatchObject({ rank: 1, county: 'Pecos', median_months: 16.6, as_of: '2026-11-05' });
    expect(ia.counties[0].source).toContain('ERCOTQueue');
    expect(ia.as_of).toBe('2026-11-05');
  });
  it('preview: the ranking is named as withheld, dated, never a DCPI market lead', () => {
    const ia = buildCountyRankAnswer(ctxC(COUNTY_ASKS[2], 'TX'), [ex('get_refined_queue', { state: 'TX' }, TX_PREVIEW)], null);
    expect(ia.headline).toMatch(/^County time to power for Texas: DC Hub ranks ERCOT counties by the median months/);
    expect(ia.headline).toContain('as of 2026-11-05');
    expect(ia.headline).toContain('withheld at this access level');
    expect(ia.headline).not.toMatch(LINE_BANNED);
    expect(ia.headline).not.toMatch(/DCPI/);
  });
  it('Virginia: says plainly there is no county figure there, and why, with the PJM-wide estimate named withheld', () => {
    const ia = buildCountyRankAnswer(ctxC(COUNTY_ASKS[0], 'VA'), [ex('get_refined_queue', { state: 'VA' }, VA_PREVIEW)], null);
    expect(ia.headline).toMatch(/^No county ranking for Virginia: DC Hub measures county time to power only for ERCOT \(Texas\) counties/);
    expect(ia.headline).toContain('PJM publishes no such dates');
    expect(ia.headline).toContain('withheld at this access level');
    expect(ia.evidence.join(' ')).toContain('312 active interconnection-queue projects in VA (queue data as of 2026-12-01)');
    expect(ia.evidence.join(' ')).toContain('Campbell County (2)');
    expect(ia.not_established.join(' ')).toContain('do not rank its counties by time to power');
  });
  it('a queue step that timed out names the direct call', () => {
    const ia = buildCountyRankAnswer(ctxC(COUNTY_ASKS[3], 'OH'), [{ step: 1, tool: 'get_refined_queue', args: { state: 'OH' }, status: 'timed_out', ms: 20000 }], null);
    expect(ia.headline).toContain('call get_refined_queue state=OH directly');
  });
});

describe('grid history: the answer leads with a dated series summary', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ period: `2026-11-${String(i + 1).padStart(2, '0')}`, value: 90000 + (i % 7) * 1000 + (i === 12 ? 9000 : 0) }));
  const FULL = { ok: true, _entity: 'grid_history', region: 'PJM', respondent: 'PJM', metric: 'demand', resample: 'day', agg: 'mean',
    start: '2026-11-01', end: '2026-11-30', units: 'MWh', series_id: 'eia:daily-region-data:PJM', as_of: '2026-11-30',
    rows_total: 30, rows_returned: 30, rows, source: 'U.S. EIA, Hourly Electric Grid Monitor (EIA-930), api.eia.gov/v2 (public domain)' };
  const PREVIEW = { ...FULL, rows: rows.slice(-PREVIEW_ROWS), rows_returned: PREVIEW_ROWS, rows_capped: true };

  it('date ranges, "past N months" and "history" read the window asked', () => {
    expect(gridHistoryArgs(HISTORY_ASKS[2], NOW)).toEqual({ metric: 'demand', start: '2026-10-01', end: '2026-11-30', resample: 'day', agg: 'mean' });
    expect(gridHistoryArgs(HISTORY_ASKS[0], NOW)).toMatchObject({ start: '2026-11-02', end: '2026-12-01', resample: 'day' });
    expect(gridHistoryArgs(HISTORY_ASKS[1], NOW)).toMatchObject({ start: '2026-09-03', resample: 'day' });
  });

  it('full rows: newest value, min-max range with their periods, span, source and as_of', () => {
    expect(historySummary(FULL)).toBe('PJM total demand by day, 2026-11-01 to 2026-11-30 (30 rows): newest 2026-11-30 91,000 MWh; '
      + 'range 90,000 MWh (2026-11-01) to 104,000 MWh (2026-11-13) (EIA-930, as of 2026-11-30).');
  });

  it('the preview taste publishes the newest row (it said "headline unmeasured" and withheld every row)', () => {
    const built = buildFreeDecisionTaste('get_grid_data', PREVIEW, {});
    const env = built.envelope;
    expect(env._entity).toBe('grid_history');
    expect(env.taste.headline).toMatchObject({ value: 91000, window: '2026-11-30', as_of: '2026-11-30' });
    expect(env.rows).toBeUndefined();
    expect(env.withheld).toEqual([{ section: 'older_rows', count: 29 }, { section: 'min_max_range', count: 2 }]);
    expect(JSON.stringify(env)).not.toContain('UNMEASURED');
    const s = historySummary(env);
    expect(s).toBe('PJM total demand by day, 2026-11-01 to 2026-11-30 (30 rows): newest 2026-11-30 91,000 MWh; the older rows and the '
      + 'min-max range over the window are withheld at this access level (EIA-930, as of 2026-11-30).');
    expect(s).not.toMatch(LINE_BANNED);
    expect(factsFromStep('get_grid_data', env, { iso: 'PJM' })[0]).toMatchObject({ as_of: '2026-11-30', text: s });
    expect(historyTasteParts({ _entity: 'x' })).toBe(null);
  });

  it('the plan answer leads with the summary; a step that did not answer names the direct call', () => {
    const env = buildFreeDecisionTaste('get_grid_data', PREVIEW, {}).envelope;
    const args = { iso: 'PJM', metric: 'demand', start: '2026-11-01', end: '2026-11-30', resample: 'day', agg: 'mean' };
    const ia = buildHistoryAnswer({ intent: HISTORY_ASKS[0], intent_class: 'grid_history' }, [ex('get_grid_data', args, env)], null);
    expect(ia.headline).toMatch(/^PJM total demand by day, 2026-11-01 to 2026-11-30 \(30 rows\): newest 2026-11-30 91,000 MWh/);
    expect(ia.as_of).toBe('2026-11-30');
    expect(ia.not_established.join(' ')).toContain('min-max range');
    const t = buildHistoryAnswer({ intent: HISTORY_ASKS[0], intent_class: 'grid_history' },
      [{ step: 1, tool: 'get_grid_data', args, status: 'timed_out', ms: 10000 }], null);
    expect(t.headline).toBe('PJM history did not answer inside the plan (timed_out after 10,000 ms); call get_grid_data iso=PJM '
      + 'metric=demand start=2026-11-01 end=2026-11-30 resample=day agg=mean directly for the series.');
  });
});

describe('execute_plan on a stub backend', () => {
  const KEYLESS = { 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.81' };
  const PRO = { 'x-api-key': PRO_KEY, 'user-agent': 'dchub-qa-readonly', 'x-dc-client-ip': '203.0.113.82' };
  let H, fence, S;
  const sc = (r) => r.msg.result.structuredContent || JSON.parse(r.msg.result.content.find((b) => b.text.trim().startsWith('{')).text);
  const lead = (r) => r.msg.result.content.map((b) => b.text).find((t) => /Source: DC Hub/.test(t)) || '';
  const hist = (region, q) => {
    const n = 30;
    const all = Array.from({ length: n }, (_, i) => ({ period: `2026-11-${String(i + 1).padStart(2, '0')}`, value: 80000 + i * 100 }));
    const preview = q.get('preview') === '1';
    const rows = preview ? all.slice(-PREVIEW_ROWS) : all;
    return { ok: true, _entity: 'grid_history', region: region.toUpperCase(), respondent: region.toUpperCase(), metric: 'demand',
      resample: q.get('resample') || 'day', agg: q.get('agg') || 'mean', start: q.get('start') || '2026-11-01', end: q.get('end') || '2026-11-30',
      units: 'MWh', series_id: `eia:daily-region-data:${region.toUpperCase()}`, as_of: '2026-11-30', rows_total: n, rows_returned: rows.length,
      rows, ...(preview ? { rows_capped: true, cap_note: `${n} rows in the window; the newest ${PREVIEW_ROWS} are shown at this access level.` } : {}),
      source: 'U.S. EIA, Hourly Electric Grid Monitor (EIA-930), api.eia.gov/v2 (public domain)' };
  };
  beforeAll(async () => {
    fence = fenceNetwork();
    H = await startHarness({ extraRoutes: async (p, req, body, u) => {
      const q = u ? u.searchParams : new URLSearchParams();
      const m = /^\/api\/v1\/grid\/history\/([a-z0-9-]+)$/.exec(p);
      if (m) return { status: 200, body: hist(m[1], q) };
      if (p === '/api/v1/interconnection-queue/refined') {
        const st = String(q.get('state') || '').toUpperCase();
        return { status: 200, body: st === 'VA' ? VA_PREVIEW : TX_FULL };
      }
      return undefined;
    } });
    process.env.VITEST = process.env.VITEST || '1';
    S = await import('../server.mjs');
  }, 240_000);
  afterAll(async () => { if (H) await H.stop(); if (fence) fence.restore(); }, 60_000);

  it('the planner routes every county phrasing to county_ttp and every history phrasing to grid_history, never discover_tools', () => {
    for (const t of COUNTY_ASKS) {
      const p = S._planQuery(t, {});
      expect(p.intent_class, t).toBe('county_ttp');
      expect(p.recommended_sequence[0].tool).toBe('get_refined_queue');
      expect(p.recommended_sequence.map((s) => s.tool)).not.toContain('discover_tools');
    }
    expect(S._planQuery(COUNTY_ASKS[0], {}).recommended_sequence[0].args_hint).toEqual({ state: 'VA' });
    for (const t of HISTORY_ASKS) {
      const p = S._planQuery(t, {});
      expect(p.intent_class, t).toBe('grid_history');
      expect(p.recommended_sequence.map((s) => s.tool)).toEqual(['get_grid_data']);
    }
  });

  it('a history step inside a plan has a stated ceiling', () => {
    expect(HISTORY_STEP_CEILING_MS).toBe(10000);
    expect(S._execStepCapMs('get_grid_data', {})).toBe(HISTORY_STEP_CEILING_MS);
    expect(S._execStepCapMs('get_grid_data', { DCHUB_PLAN_GRID_DATA_MS: '6000' })).toBe(6000);
  });

  it('keyless "PJM demand history for the last 30 days" leads with a dated series summary, under the ceiling', async () => {
    const t0 = Date.now();
    const r = await H.call('/mcp', 'execute_plan', { intent: HISTORY_ASKS[0] }, KEYLESS);
    const ms = Date.now() - t0;
    const o = sc(r);
    expect(o.intent_class).toBe('grid_history');
    // The server reads the real clock, so the window moves daily; gridHistoryArgs is pinned against NOW above.
    const win = gridHistoryArgs(HISTORY_ASKS[0], new Date());
    expect(o.intent_answer.headline.startsWith(`PJM total demand by day, ${win.start} to ${win.end} (30 rows): `)).toBe(true);
    expect(o.intent_answer.headline).toMatch(/^PJM total demand by day, \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2} \(30 rows\): newest 2026-11-30 82,900 MWh; the older rows and the min-max range over the window are withheld at this access level \(EIA-930, as of 2026-11-30\)\./);
    expect(lead(r)).toMatch(/PJM total demand by day/);
    expect(lead(r)).not.toMatch(/no figure in them could be summarised/);
    expect(o.executed.map((e) => e.tool)).not.toContain('discover_tools');
    console.log(`[reach] keyless history plan, local stub backend: ${ms} ms (ceiling ${HISTORY_STEP_CEILING_MS} ms per step)`);
    expect(ms).toBeLessThan(HISTORY_STEP_CEILING_MS);
  }, 120_000);

  it('full access: the history answer carries the min-max range', async () => {
    const o = sc(await H.call('/mcp', 'execute_plan', { intent: HISTORY_ASKS[2] }, PRO));
    expect(o.intent_answer.headline).toMatch(/^MISO total demand by day, 2026-10-01 to 2026-11-30 \(30 rows\): newest 2026-11-30 82,900 MWh; range 80,000 MWh \(2026-11-01\) to 82,900 MWh \(2026-11-30\)/);
  }, 120_000);

  it('the Virginia county ask leads with the county answer, not a DCPI market card', async () => {
    const r = await H.call('/mcp', 'execute_plan', { intent: COUNTY_ASKS[0] }, KEYLESS);
    const o = sc(r);
    expect(o.intent_class).toBe('county_ttp');
    expect(o.executed.map((e) => e.tool)).not.toContain('get_market_dcpi_rank');
    expect(o.intent_answer.headline).toMatch(/^No county ranking for Virginia/);
    expect(lead(r)).toMatch(/No county ranking for Virginia/);
    expect(lead(r)).not.toMatch(/^DCPI \d/);
  }, 120_000);

  it('the Texas county ask with full access leads with the ranked counties', async () => {
    const r = await H.call('/mcp', 'execute_plan', { intent: COUNTY_ASKS[1] }, PRO);
    const o = sc(r);
    expect(o.intent_answer.headline).toMatch(/^County time to power for Texas: Fastest ERCOT counties by median months/);
    expect(o.intent_answer.counties.map((c) => c.county)).toEqual(['Pecos', 'Glasscock']);
    expect(lead(r)).toMatch(/County time to power for Texas: Fastest ERCOT counties/);
  }, 120_000);
});
