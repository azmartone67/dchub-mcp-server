// Grok daily 2026-12-02 (LAND) + QA 2026-12-02: one block per item. Payload shapes are the live keyless ones of that day.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { colocationSequence, coloSignals, facilitySlugsFromSearch } from '../lib/colocation-plan.mjs';
import { buildColocationAnswer, rowsTableMd, capacityReadLine, CAPACITY_ASK_LINE } from '../lib/colocation-answer.mjs';
import { selfBuildRow, leasableRows } from '../lib/self-build.mjs';
import { pairLines } from '../lib/plan-pairs.mjs';
import { withheldLine, withheldList, withheldFieldLabel, WITHHELD_LABELS, WITHHELD_LABELS_V2, WITHHELD_INTERNAL } from '../lib/withheld-copy.mjs';
import { LINE_BANNED } from '../lib/preview-scope.mjs';
import { siteScreenFacts, siteStateOf, bindSitePermit, countyMoratoriumLine } from '../lib/site-screen-facts.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { queueDateWord } from '../lib/queue-data-words.mjs';
import { _planQuery, _execResolveArgs, _execConstraintSlug } from '../server.mjs';

const ex = (step, tool, args, result, status = 'executed') => ({ step, tool, args, status, result });
afterEach(() => vi.useRealTimers());

describe('1. a two-facility compare keeps its power side and names a hold', () => {
  const Q = 'Compare Equinix DA11 Dallas and Digital Realty DFW for colocation: connectivity and power';
  it('peering only when asked, and the power step fits the default six', () => {
    const p = _planQuery(Q, {});
    const tools = p.recommended_sequence.map((s) => s.tool);
    expect(tools).not.toContain('get_peering_intel');
    expect(tools.indexOf('get_grid_intelligence')).toBeGreaterThanOrEqual(0);
    expect(tools.indexOf('get_grid_intelligence')).toBeLessThan(6);
    const q = _planQuery('Compare Equinix DA11 Dallas and Digital Realty DFW for colocation: internet exchange peering', {});
    expect(q.recommended_sequence.map((s) => s.tool)).toContain('get_peering_intel');
  });
  it('a held market says the verdict is not available, never "no figure this caller can read"', () => {
    const held = { ok: true, market_slug: 'dallas', market_name: 'Dallas', dcpi_hold: { hold_id: 117162, markets: ['dallas'] } };
    const l = pairLines([ex(5, 'get_market_dcpi_rank', { market_slug: 'dallas' }, held)], (e) => e.result).data_center.line;
    expect(l).toContain('Dallas: DCPI verdict not available for this market right now');
    expect(l).not.toMatch(/no figure this caller|117162/);
    const plain = pairLines([ex(5, 'get_market_dcpi_rank', { market_slug: 'dallas' }, { ok: true, market_name: 'Dallas' })], (e) => e.result).data_center.line;
    expect(plain).toContain('no figure this caller can read came back');
  });
  it('a failed facility read on one side never borrows the other side\'s facility', () => {
    const A = { name: 'Equinix DA11 - Dallas', provider: 'Equinix', city: 'Dallas', state: 'TX', slug: 'eq-da11', as_of: '2026-12-02' };
    const B = { name: 'Digital Realty DFW Campus', provider: 'Digital Realty', city: 'Dallas', state: 'TX', slug: 'dlr-dfw', as_of: '2026-03-30' };
    const a = buildColocationAnswer({ intent: 'Compare Equinix DA11 Dallas and Digital Realty DFW', intent_class: 'colocation', pair: { a: 'Equinix DA11 Dallas', b: 'Digital Realty DFW' }, today: '2026-12-02' }, [
      ex(1, 'search_facilities', { query: 'Equinix DA11 Dallas' }, { data: [A] }),
      ex(2, 'search_facilities', { query: 'Digital Realty DFW' }, { data: [B] }),
      ex(3, 'get_facility', { slug: 'eq-da11' }, { error: 'API 429' }, 'failed'),
      ex(4, 'get_facility', { slug: 'dlr-dfw' }, { data: { name: B.name, provider: B.provider } }),
    ]);
    expect(a.headline).toMatch(/^Equinix DA11 .* vs Digital Realty DFW Campus/);
    expect(a.facility_rows.map((r) => r.name)).toEqual(['Equinix DA11 - Dallas', 'Digital Realty DFW Campus']);
  });
  it('the compare table carries no URL', () => {
    expect(rowsTableMd([{ name: 'A', url: 'https://dchub.cloud/facilities/a' }, { name: 'B', url: 'https://dchub.cloud/facilities/b' }])).not.toMatch(/https?:|Link/);
  });
});

describe('2. the spoken "Withheld here:" line', () => {
  const QA = ['data', 'build_rate_pct', 'market_count', 'build_count', 'queue_depth_gw', 'demand_24h', 'peak_mw', 'min_mw',
    'load_factor', 'generation_mix_mw', 'generation_mix_pct'];
  const ALL = [...QA, 'queued_load_data_center_gw', 'queued_load_dc_share_pct', 'top_subregions', 'dark_screen', 'single_carrier_risk', 'verdict_short',
    'capacity_auction_price_usd_mw_day', 'forward_load_mw', 'horizon_months', 'queues_ingested', 'is_headroom'];
  it('no raw key wording, and internal keys are never named', () => {
    for (const f of ALL) expect(withheldFieldLabel(f), f).not.toMatch(/\bpct\b|(?<![(]|per )\b(?:gw|mw)\b(?!\))|verdict short|dark screen|is headroom|_/i);
    for (const f of WITHHELD_INTERNAL) expect(withheldFieldLabel(f)).toBe('');
  });
  it('six named, the rest counted; the full list is untouched', () => {
    const l = withheldLine(QA);
    expect(l).toBe('Withheld here: the rows past this preview, share of markets rated BUILD, markets scored, markets rated BUILD, queue depth (GW), hourly demand readings and 4 more.');
    expect(withheldList(QA)).toContain('generation mix');
  });
  it('the kill switch gives back the earlier line', () => {
    process.env.DCHUB_WITHHELD_LABELS_V2 = '0';
    try { expect(withheldLine(QA)).toMatch(/build rate pct.*generation mix pct\.$/); } finally { delete process.env.DCHUB_WITHHELD_LABELS_V2; }
  });
  it('every label survives its own wording rules and reads back as itself', () => {
    for (const v of Object.values({ ...WITHHELD_LABELS, ...WITHHELD_LABELS_V2 })) { expect(v).not.toMatch(LINE_BANNED); expect(withheldFieldLabel(v), v).toBe(v); }
  });
});

describe('3. a site screen reads moratoria in the site\'s own state', () => {
  const L1 = 'Screen a 100 MW data center site at 39.0438,-77.4874 for power, flood, water and permitting';
  const LOUDOUN = { class: 'moratorium', stage: 'enacted', scope: 'local', state: 'VA', jurisdiction: 'Loudoun County', effective_date: '2026-11-17',
    as_of: '2026-11-18', as_of_basis: 'source_publish_date', title: 'Loudoun Supervisors Approve 12-Month Data Center Pause', updated_at: '2026-11-27' };
  const risk = (fz) => ({ location: { county: 'Loudoun', state: 'Virginia' }, hazards: { 'Riverine Flooding': 'Relatively Moderate' }, flood_zone_at_point: fz });
  const site = (p) => ({ verdict: 'BUILD', overall_verdict: 'BUILD', site_context: { blocks: [{ key: 'flood', status: 'answered' }] }, ...p });

  it('the step waits for the read that names the state, and reads the moratorium class', () => {
    const s = _planQuery(L1, {}).recommended_sequence.find((x) => x.tool === 'get_permitting_intel');
    expect(s.args_hint.class).toBe('moratorium');
    expect(s.args_hint.state).toMatch(/^<site_state/);
    expect(s.depends_on.length).toBe(2);
    expect(_execResolveArgs(s.args_hint, { site_state: ['VA'] }, {}, false).args).toEqual({ state: 'VA', class: 'moratorium' });
    expect(_execResolveArgs(s.args_hint, { finalist_state: ['TX'] }, {}, false).unresolved).toBe('state');   // never another kind's state
  });
  it('the state comes from the point reads, as a code', () => {
    expect(siteStateOf('get_disaster_risk', { location: { state: 'Virginia' } })).toBe('VA');
    expect(siteStateOf('get_water_risk', { state: 'VA' })).toBe('VA');
    expect(siteStateOf('get_water_risk', { state: 'Ontario' })).toBeNull();
    expect(siteStateOf('get_energy_prices', { state: 'VA' })).toBeNull();
    expect(bindSitePermit({ tool: 'get_permitting_intel', args_hint: { state: 'OH' }, permit_check: true }, []).args_hint).toEqual({ state: 'OH', class: 'moratorium' });
  });
  const run = (records, fz = { status: 'measured', zone: 'X' }) => [
    ex(1, 'analyze_site', { lat: 39.04, lon: -77.48 }, site()), ex(3, 'get_disaster_risk', { lat: 39.04, lon: -77.48 }, risk(fz)),
    ex(5, 'get_permitting_intel', { state: 'VA', class: 'moratorium' }, { records, count: null, _records_total_available: records.length })];
  it('an enacted pause in the site\'s county leads; another county, a proposal or another state does not', () => {
    expect(siteScreenFacts(run([LOUDOUN]), null, L1).moratorium).toContain('Loudoun County has an enacted data-center moratorium, in effect since 2026-11-17');
    for (const r of [{ ...LOUDOUN, jurisdiction: 'Fairfax County' }, { ...LOUDOUN, stage: 'proposed' }, { ...LOUDOUN, state: 'MD' }, { ...LOUDOUN, class: 'local_sentiment' }]) {
      expect(siteScreenFacts(run([r]), null, L1).moratorium, JSON.stringify(r)).toBeUndefined();
    }
    const s = { args: { state: 'VA' }, p: { records: [{ ...LOUDOUN, effective_date: '2027-02-01' }] } };
    expect(countyMoratoriumLine(s, 'Loudoun', '2026-12-02')).toContain('effective 2027-02-01');
  });
  it('the headline carries the pause before the flood line', () => {
    const a = buildIntentAnswer({ intent: L1, intent_class: 'site_analysis', requested_mw: 100 }, run([LOUDOUN]));
    expect(a.headline.indexOf('County pause: Loudoun County')).toBeGreaterThan(0);
    expect(a.headline.indexOf('County pause')).toBeLessThan(a.headline.indexOf('Flood:'));
    expect(a.headline).not.toMatch(/site verdict BUILD at/);
  });
  it('a failed flood read says not read in this run, never "answered in the full report"', () => {
    const ne = siteScreenFacts(run([], { status: 'unavailable', reason: 'the NFHL query failed' }), null, L1).not_established.join(' ');
    expect(ne).toContain('was not read in this run');
    expect(ne).not.toContain('full site report');
  });
});

describe('4. cloud operators\' own campuses are not colocation rows', () => {
  const aws = { slug: 'aws-us-east-1', name: 'AWS US-East-1 Ashburn Campus', provider: 'Amazon Web Services' };
  const eqx = { slug: 'equinix-dc11', name: 'DC11', provider: 'Equinix', city: 'Ashburn' };
  it('matches the operator, not a name that mentions a cloud', () => {
    for (const provider of ['Amazon Web Services', 'AWS', 'Microsoft Azure', 'Google', 'Google LLC', 'Meta', 'Meta Platforms, Inc.']) expect(selfBuildRow({ provider }), provider).toBe(true);
    for (const provider of ['Equinix', 'Metaform', 'Googleplex Storage'.replace('Google', 'Goggle'), 'Digital Realty', 'Applied Digital', '']) expect(selfBuildRow({ provider, name: 'AWS Direct Connect site' }), provider).toBe(false);
  });
  it('drops them while another row is left, and keeps a list that is only them', () => {
    expect(leasableRows([aws, eqx])).toEqual([eqx]);
    expect(leasableRows([aws])).toEqual([aws]);
    expect(facilitySlugsFromSearch({ data: [aws, eqx] }, 1, 'Ashburn', null, { leasable: true })).toEqual(['equinix-dc11']);
    expect(facilitySlugsFromSearch({ data: [aws, eqx] }, 1, 'Ashburn')).toEqual(['aws-us-east-1']);
  });
  it('the answer lists the colocation row', () => {
    const q = 'Colocation options in Northern Virginia (Ashburn) for about 500 kW';
    const cs = coloSignals(q, {});
    const a = buildColocationAnswer({ intent: q, intent_class: 'colocation', metro: cs.metro, kw: 500, today: '2026-12-02' },
      [ex(2, 'search_facilities', { query: 'Ashburn', state: 'VA' }, { data: [aws, eqx] })]);
    expect(JSON.stringify(a.facility_rows)).toContain('DC11');
    expect(JSON.stringify(a)).not.toMatch(/AWS|Amazon/);
  });
});

describe('5. Capacity Source and the timeline date', () => {
  const empty = { ok: true, items: [], count: 0, total: 0, as_of: '2026-12-02T10:00:00Z' };
  const q = 'What colocation is available right now in Atlanta for 5 MW?';
  const metro = coloSignals(q, {}).metro;
  const search = ex(2, 'search_facilities', { query: 'Atlanta', state: 'GA' }, { data: [{ slug: 'qts-1', name: 'QTS Suwanee', provider: 'QTS' }] });
  const ask = (steps) => buildColocationAnswer({ intent: q, intent_class: 'colocation', metro, kw: 5000, today: '2026-12-02' }, steps).headline;
  it('says no live listing matches when the plan read it, and points at the tool only when it did not', () => {
    const h = ask([search, ex(5, 'source_capacity', { state: 'GA', min_mw: 5 }, empty)]);
    expect(h).toContain('Capacity Source: no live listing matches this request (checked 2026-12-02).');
    expect(h).not.toContain('ask it with source_capacity');
    expect(ask([search])).toContain(CAPACITY_ASK_LINE);
  });
  it('never claims none when a listing matched or the read failed', () => {
    const s = (p) => [{ tool: 'source_capacity', p }];
    expect(capacityReadLine(s({ ok: true, items: [{ slug: 'x' }] }), '2026-12-02')).toMatch(/^Capacity Source: 1 live listing matches this request \(checked 2026-12-02\)/);
    expect(capacityReadLine(s({ ok: false, items: [] }), '2026-12-02')).toBeNull();
    expect(capacityReadLine(s({ error: 'x' }), '2026-12-02')).toBeNull();
    expect(capacityReadLine([], '2026-12-02')).toBeNull();
  });
  it('the POWER SIDE line of an off-ISO state is dated by its read', () => {
    const tl = { ok: true, as_of: '2026-12-03T01:35:32Z', state: 'GA', iso_context: ['SOCO'], queue_context: { active_projects: 0, active_mw: null, as_of: null, by_iso: [] } };
    const p = pairLines([ex(3, 'get_power_availability_timeline', { state: 'GA' }, tl)], (e) => e.result).power;
    expect(p.line).toContain('(read 2026-12-02)');
    expect(p.line).not.toContain('undated');
    expect(p.as_of).toBe('2026-12-02');   // 5.78: the day the line says
  });
});

describe('6. one date rule', () => {
  const pjm = { iso: 'PJM', as_of: '2026-12-02T19:00:00Z', demand_period: '2026-12-02T19',
    taste: { headline: { name: 'demand_mw', label: 'PJM demand', value: 94901, unit: 'MW', window: '2026-12-02T19', as_of: '2026-12-02T19:00:00Z' } } };
  it('a demand hour past the age limit is not a reading in get_grid_intelligence either', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T20:30:00Z'));
    expect(factsFromStep('get_grid_intelligence', pjm, { iso: 'PJM' })[0].text).toContain('94,901 MW');
    vi.setSystemTime(new Date('2026-12-03T00:30:00Z'));
    const late = factsFromStep('get_grid_intelligence', pjm, { iso: 'PJM' });
    expect(late.map((f) => f.text).join(' ')).toMatch(/not shown as a current load/);
    expect(late.map((f) => f.text).join(' ')).not.toContain('94,901');
    expect(late[0].tool).toBe('get_grid_intelligence');
    const keyed = factsFromStep('get_grid_intelligence', { ...pjm, avg_time_to_power_months: 50 }, { iso: 'PJM' });
    expect(keyed[0].text).toContain('average time to power 50 months');
  });
});

describe('7 + QA. wording', () => {
  it('a live queue feed is "collected", a report is "as of"', () => {
    const f = (basis) => ({ freshness_by_iso: { X: { source_as_of: '2026-12-02', source_as_of_basis: basis } } });
    expect(queueDateWord(f('live_feed_fetch_date'))).toBe('collected');
    expect(queueDateWord(f('published_report'))).toBe('as of');
    expect(queueDateWord(null)).toBe('as of');
    const q = { count_total_matching: 174, ...f('live_feed_fetch_date') };
    const a = buildIntentAnswer({ intent: '300 MW near New Albany, Ohio within 36 months', intent_class: 'capacity_search', requested_mw: 300,
      constraint_iso: ['PJM'], named_markets: ['new-albany'] }, [ex(1, 'get_refined_queue', { iso: 'PJM' }, q)]);
    expect(a.evidence.join(' ')).toContain('queue data collected 2026-12-02');
    expect(a.geography).toBe('New Albany (PJM)');
    expect(a.headline).not.toContain('PJM (ISO)');
  });
  it('a zero queue sum never rides the header, and a sum says what it is', () => {
    const h = (mw) => buildPlanFactHeader({ _entity: 'plan_execution', intent_class: 'capacity_search', executed: [ex(2, 'get_refined_queue', { state: 'OR' }, { total_queued_mw: mw })] });
    expect(h(0)).not.toContain('Queue rows sum');
    expect(h(1200)).toContain('1,200 MW of requested generation, not headroom');
  });
});

describe('QA: Hillsboro, Oregon reads its own market', () => {
  it('Hillsboro, OR binds hillsboro; Portland, OR keeps portland-or; another Hillsboro binds neither', () => {
    expect(_execConstraintSlug('100 MW near Hillsboro, Oregon')).toBe('hillsboro');
    expect(_execConstraintSlug('100 MW near Portland, Oregon')).toBe('portland-or');
    expect(_execConstraintSlug('100 MW near Hillsboro, Texas')).toBeNull();
  });
});
