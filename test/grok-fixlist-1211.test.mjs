// Grok -> Brain 2026-12-11 (5:48 PM MST), items 10-14: keyless execute_plan leads that only said "withheld", a WECC pick
// with no queue number, a shortlist not said to be unsized, and a market MW move with no basis. Payloads are trimmed from
// the live keyless reads of 2026-12-11/12 (get_pipeline, get_market_intel, get_power_availability_timeline, source_capacity).
import { describe, it, expect } from 'vitest';
import { buildCapacitySidesAnswer, buildPipelineStatusAnswer, coloSupplyLine } from '../lib/pipeline-status.mjs';
import { buildCrossDomainAnswer, marketIntelFact } from '../lib/cross-domain-answer.mjs';
import { buildColocationAnswer } from '../lib/colocation-answer.mjs';
import { nonUsLead } from '../lib/keyless-lead-context.mjs';
import { VERIFIED_MW_BASIS } from '../lib/market-one-reading.mjs';

const withheldSentences = (t) => t.split(/(?<=[.])\s+(?=[A-Z])/).filter((x) => /withheld/i.test(x));
const step = (tool, args, result) => ({ step: 1, tool, args, status: 'executed', depth: 'preview', result });
const HELD = { status: 'construction', capacity: null, confidence: 'curated', names_withheld: true };
const pipe = (market, args, rows = [HELD, HELD]) => step('get_pipeline', args, { success: true, preview_is_partial: true, trial_preview: true,
  total_count: null, count: null, last_updated: '2026-12-12T01:14:21.289689', scope: { market }, data: rows,
  names_withheld: 'Preview: project names, companies, sources and MW are withheld at this access level.' });
const brief = (market, name, n, rep, v) => step('get_market_intel', { market }, { market: { name }, as_of: '2026-12-11T21:21:24Z',
  stats: { facility_count: n, mw_reporting_count: rep, total_power_mw: 6301.5 }, siting: { mw: { verified: v } } });
const timeline = (state, n, iso) => step('get_power_availability_timeline', { state }, { state, preview_is_partial: true,
  queue_context: { active_projects: n, active_mw: null, active_mw_projects: n, as_of: '2026-12-11T05:57:44Z', by_iso: [{ iso, active_projects: n }] } });
const noListing = (args) => step('source_capacity', args, { count: 0, items: [], retrieval_receipt: { retrieved_at: '2026-12-12T01:14:00Z' } });

describe('item 11: cd1 / cd2 / cd4', () => {
  const ex = () => [pipe('Northern Virginia', { market: 'northern-virginia', status: 'construction' }),
    brief('northern-virginia', 'Ashburn', 448, 179, { operational_mw: 6577, under_construction_mw: 745, planned_mw: 255 }),
    timeline('VA', 312, 'PJM'), noListing({ state: 'VA' })];
  it('cd1 says withheld once, gives a dated queue count and the Capacity Source line', () => {
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity', state: 'VA' }, ex(), new Map());
    expect(withheldSentences(a.headline)).toHaveLength(1);
    expect(a.headline).toContain('2 projects in this preview');
    expect(a.headline).toContain('6,577 MW operational');
    expect(a.headline).toMatch(/VA: 312 active generation requests located in the state.*\(PJM queue rows\).*as of 2026-12-1[01]/);
    expect(a.headline).toContain('Capacity Source has no matching listing yet');
    expect(a.facts.some((f) => f.tool === 'get_power_availability_timeline' && /312/.test(f.text))).toBe(true);
  });
  it('a status ask (same question, facility_search class) says it once too', () => {
    const a = buildPipelineStatusAnswer({ intent_class: 'facility_search', status: 'construction' }, ex(), new Map());
    expect(withheldSentences(a.headline)).toHaveLength(1);
    expect(a.headline).toContain('312 active generation requests');
  });
  it('cd2 keeps its campuses and says it once', () => {
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity', state: 'TX' }, [pipe('', { state: 'TX', status: 'construction' }),
      brief('dallas', 'Dallas', 344, 63, { operational_mw: 1166 }), timeline('TX', 1853, 'ERCOT'),
      step('search_facilities', { state: 'TX', min_capacity_mw: 100 }, { data: [{ name: 'Yondr Lancaster TX Campus', provider: 'Yondr Group', power_mw: 550 }] })], new Map());
    expect(withheldSentences(a.headline)).toHaveLength(1);
    expect(a.headline).toContain('Yondr Lancaster TX Campus (Yondr Group, 550 MW)');
    expect(a.headline).toContain('1,853 active generation requests');
  });
  it('cd4: the supply line carries the queue count, and none is made up when no ISO covers the place', () => {
    const t = coloSupplyLine([pipe('Dallas', { market: 'dallas', status: 'construction' }), timeline('TX', 1853, 'ERCOT')], new Map());
    expect(withheldSentences(t.text)).toHaveLength(1);
    expect(t.text).toContain('1,853 active generation requests');
    const none = coloSupplyLine([pipe('Atlanta', { market: 'atlanta', status: 'construction' }), timeline('GA', 0, 'SERC')], new Map());
    expect(none.text).not.toMatch(/active generation requests/);
  });
  it('nothing withheld is printed: a name on a preview row never reaches the answer, nor its MW the lead', () => {
    const rows = [{ status: 'construction', project: 'Secret Campus', company: 'Acme DC', capacity: 432, confidence: 'curated' }];
    const p = pipe('Phoenix', { market: 'phoenix', status: 'construction' }, rows);
    delete p.result.names_withheld;
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity' }, [p], new Map());
    expect(a.headline).toContain('1 project in this preview');
    expect(JSON.stringify(a)).not.toMatch(/Secret Campus|Acme DC/);
    expect(a.headline).not.toContain('432');
  });
  it('a full read is unchanged: projects by name, no withheld sentence, no added context', () => {
    const full = { step: 1, tool: 'get_pipeline', args: { market: 'phoenix', status: 'construction' }, status: 'executed', result: { success: true,
      total_count: 1, count: 1, as_of: '2026-12-10', data: [{ project: 'Mesa Campus', company: 'Acme DC', capacity: 100, status: 'construction', confidence: 'curated' }] } };
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity' }, [full, timeline('TX', 1853, 'ERCOT')], new Map());
    expect(a.headline).toContain('Mesa Campus');
    expect(a.headline).not.toMatch(/active generation requests|withheld/);
  });
});

describe('item 10: cd5 Frankfurt', () => {
  const FRA = { slug: 'frankfurt', name: 'Frankfurt', iso: 'ENTSOE-DE', state: 'DE' };
  const RB = { entries: [{ need: 'European grid-connection and AI-power context', owned_by: ['enfy.nl', 'GridLabs', 'TRAVERSE'] }] };
  const intel = step('get_market_intel', { market: 'frankfurt' }, { market: { name: 'Frankfurt' }, as_of: '2026-12-12T00:25:23Z', _gated: true,
    preview_is_partial: true, _facility_count_withheld: true, _mw_withheld: true, _top_providers_withheld: true,
    taste: { headline: { name: 'dcpi_verdict', value: 'AVOID', as_of: '2026-12-12T00:25:23Z', provisional: true } } });
  const ex = [pipe('Frankfurt', { market: 'frankfurt' }, [{ status: 'announced', capacity: null, confidence: 'reported', names_withheld: true }]),
    intel, noListing({ location: 'frankfurt' })];
  const full = (e) => e.result;
  it('leads with the coverage limit, the DCPI verdict and the route-back, and no sentence only says withheld', () => {
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity', non_us: nonUsLead({ outlook: FRA, routeBack: RB }, ex, full) }, ex, new Map());
    expect(a.headline).toMatch(/^Frankfurt \(Germany\) is outside DC Hub's US grid and queue coverage/);
    expect(a.headline).toContain('verdict: AVOID, provisional');
    expect(a.headline).toContain('see enfy.nl, GridLabs and TRAVERSE');
    const w = withheldSentences(a.headline);
    expect(w).toHaveLength(1);
    expect(w[0]).toContain('1 project in this preview;');
    expect(a.headline).not.toMatch(/linked news article/);   // Grok 2026-12-12 item 3
    expect(w[0]).toContain('the facility count');
  });
  it('a withheld provider list (colocation ask) gets the same lead', () => {
    const a = buildColocationAnswer({ intent: 'Which colocation providers operate in Frankfurt and how much capacity do they have?', intent_class: 'colocation',
      metro: null, metros: [], supply: true, providers: true, non_us: nonUsLead({ outlook: FRA }, ex, full) }, [intel], new Map());
    expect(a.headline).toMatch(/^Frankfurt \(Germany\) is outside/);
  });
  it('when the plan lead already states the country is not covered, the headline does not repeat it', () => {
    const n = nonUsLead({ outlook: FRA, coverageSaid: true }, ex, full);
    expect(n.text).toMatch(/^Frankfurt Data Center Power Index \(DCPI\) verdict: AVOID, provisional/);
    expect(n.text).not.toContain('is outside');
  });
  it('a US market has no such lead (Delaware is DE too)', () => {
    expect(nonUsLead({ outlook: { slug: 'wilmington', name: 'Wilmington', iso: 'PJM', state: 'DE' } }, ex, full)).toBe(null);
    expect(nonUsLead({ outlook: null }, ex, full)).toBe(null);
  });
});

describe('items 12 and 13: xd-a', () => {
  const canvas = step('site_selection_canvas', { capacity_mw: 50, max_months: 24 }, { max_months_applied: true, universe: 336, matched: 75,
    applied_filters: { verdicts: ['BUILD', 'CAUTION'], max_months: 24 }, citation: { retrieved_at: '2026-12-12T00:40:00Z' },
    shortlist: [{ market: 'North Kansas City', state: 'MO', iso: 'SPP', verdict: 'BUILD' }, { market: 'La Vista', state: 'NE', iso: 'SPP', verdict: 'BUILD' },
      { market: 'Aurora', state: 'CO', iso: 'WECC', verdict: 'BUILD' }] });
  const ctx = { intent: 'Where can I get 50 MW of colocation or powered capacity with power in under 24 months in the US, and what do grid headroom and the interconnection queue look like there?',
    intent_class: 'capacity_grid', requested_mw: 50, deadline_months: 24 };
  const ex = () => [canvas, timeline('MO', 72, 'SPP'), timeline('NE', 70, 'SPP'), timeline('CO', 62, 'SPP')];
  it('Aurora carries the dated CO count its own timeline step read, in its line and in the lead', () => {
    const a = buildCrossDomainAnswer(ctx, ex(), new Map());
    const line = a.evidence.find((x) => x.startsWith('Aurora, Colorado'));
    expect(line).toMatch(/CO: 62 active generation requests.*as of 2026-12-1[01]/);
    expect(line).toContain('not the queue of the utility serving this pick');
    expect(line).not.toContain('not read in this run');
    expect(a.headline).toMatch(/CO queue: 62 requests \(2026-12-1[01]\)/);
  });
  it('the live run, SPP queue read too: the lead holds the SPP queue, the market count and the CO count in 300 characters', () => {
    const spp = step('get_interconnection_queue', { iso: 'SPP' }, { iso: 'SPP', queued_generation_gw: 185.5, collected_at: '2026-12-10T05:00:00Z' });
    const a = buildCrossDomainAnswer(ctx, [canvas, spp, ...ex().slice(1)], new Map());
    expect(a.headline.length).toBeLessThanOrEqual(300);
    for (const t of ['SPP queue 185.5 GW', '75 of 336 scored markets', 'CO queue: 62 requests']) expect(a.headline).toContain(t);
    expect(a.not_established.join(' ')).toContain('not sized to 50 MW');
  });
  it('with no state read the line still says so', () => {
    const a = buildCrossDomainAnswer(ctx, [canvas, timeline('NE', 70, 'SPP')], new Map());
    expect(a.evidence.find((x) => x.startsWith('Aurora, Colorado'))).toContain('the CO queue slice was not read in this run');
    expect(a.headline).not.toContain('CO queue:');
    expect(a.headline).not.toMatch(/(MO|NE) queue:/);
  });
  it('the lead says the picks are not sized to the load, and each pick has an MW line or its reason', () => {
    const a = buildCrossDomainAnswer(ctx, ex(), new Map());
    expect(a.headline.length).toBeLessThanOrEqual(300);
    expect(a.headline).toContain('Not sized to 50 MW');
    const mw = a.evidence.find((x) => x.startsWith('Megawatts per pick: '));
    for (const st of ['MO', 'NE', 'CO']) expect(mw).toContain(`(${st} firm-supply MW`);
  });
});

describe('item 14: a market figure that moved says so, or names its basis', () => {
  const dallas = (n, prior) => ({ tool: 'get_market_intel', step: 1, args: { market: 'dallas' }, p: { market: { name: 'Dallas' }, as_of: '2026-12-11T21:00:00Z',
    stats: { facility_count: n, facility_count_prior: { facility_count: prior, as_of: '2026-12-10' } } } });
  it('a 6% count move is said; 3% is not', () => {
    expect(marketIntelFact(dallas(94, 100))[0].text).toContain('down 6% from 100 on 2026-12-10');
    expect(marketIntelFact(dallas(97, 100))[0].text).not.toContain('The count is');
  });
  it('a capacity answer that quotes verified MW carries the basis note', () => {
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity', state: 'TX' }, [brief('dallas', 'Dallas', 344, 63, { operational_mw: 1166 })], new Map());
    expect(a.evidence).toContain(VERIFIED_MW_BASIS);
    // 2026-12-12: Dallas went from 63 to 36 reporting sites (1,166 to 612 MW) when figures with no source were removed.
    expect(VERIFIED_MW_BASIS).toContain('an MW figure with no source is removed');
  });
});
