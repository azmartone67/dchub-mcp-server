// Agent test #2 (Grok -> Brain 2026-12-04, planner 5.83): the same question said 60.4 months, nothing or a band, and 2,111 MW
// or 576 / 100 / 500, depending on the caller; fiber and land, both asked, were in no answer.
import { describe, it, expect } from 'vitest';
import { _scrubDcpiProse, _trimForTrialForTest as trim } from '../server.mjs';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';
import { planLeadText } from '../lib/plan-lead-text.mjs';
import { buildPlanFactHeader } from '../lib/plan-fact-header.mjs';
import { ttpBandOf, ttpText, verifiedMwText, asksFiber, asksLand } from '../lib/market-one-reading.mjs';
import { withKeylessHeldVerdicts } from '../lib/dcpi-hold-verdicts.mjs';

const Q = 'Compare Columbus vs Atlanta for a 50 MW AI data center: power, land and fiber';
const AT = '2026-12-04T09:11:44Z';
const card = (slug, months, band) => ({ market_slug: slug, market_name: slug, verdict: 'AVOID', composite_score: 17.7, time_to_power_months: months, ...(band ? { time_to_power_band: band } : {}), iso: 'PJM', computed_at: AT });
const intel = (id, name, band, mw, miles, rules) => ({ market: { id, name }, as_of: AT, stats: { facility_count: 112, total_power_mw: 2111, mw_reporting_count: 12 },
  siting: { mw: { total_mw: 2111, rows_reporting: 12, verified: { operational_mw: mw[0], under_construction_mw: mw[1], planned_mw: mw[2], listed_mw: 1, as_of: '2026-12-04' } }, time_to_power: { band } },
  fiber_land: { fiber_summary: `Fiber in ${name}: about ${miles} metro route miles.`, land_summary: `Land in ${name}: no asking price.`, fiber: { route_miles: miles, route_miles_as_of: '2026-03-17', carriers: [['Zayo', 600], ['Lumen', 500], ['Lightpath', 300], ['SummitIG', 232]].map(([carrier, route_miles]) => ({ carrier, route_miles })) }, local_rules: { enacted_on_record: rules, radius_miles: 40 } } });
const run = (months, band) => [
  { step: 1, tool: 'get_market_dcpi_rank', args: { market_slug: 'columbus' }, status: 'executed', result: card('columbus', months && months[0], band && 'over_48_months') },
  { step: 2, tool: 'get_market_dcpi_rank', args: { market_slug: 'atlanta' }, status: 'executed', result: card('atlanta', months && months[1], band && '24_to_48_months') },
  { step: 3, tool: 'get_market_intel', args: { market: 'columbus' }, status: 'executed', result: intel('columbus', 'Columbus', 'over_48_months', [576, 100, 500], 1632, 0) },
  { step: 4, tool: 'get_market_intel', args: { market: 'atlanta' }, status: 'executed', result: intel('atlanta', 'Atlanta', '24_to_48_months', [574, 530, 60], 3200, 14) }];
const CTX = { intent: Q, intent_class: 'market_comparison', comparison_fallback: true, named_markets: ['columbus', 'atlanta'], requested_mw: 50, keyless: true };
const answer = (ex, q = Q) => buildIntentAnswer({ ...CTX, intent: q }, ex, new Map());

describe('one reading per market', () => {
  it('a caller with the months and one without state the same band', () => {
    const paid = answer(run([60.4, 36])).headline; const free = answer(run(null)).headline;
    expect(free).toContain('Columbus: DCPI AVOID, time to power over 48 months (as of 2026-12-04).');
    expect(free).toContain('Atlanta: DCPI AVOID, time to power 24 to 48 months (as of 2026-12-04).');
    expect(paid).toContain('time to power over 48 months (modeled 60.4)');
    expect(_scrubDcpiProse(paid)).toBe(free);          // the below-Pro scrub takes the months and leaves the band
    expect(answer(run(null, true)).markets.map((m) => m.time_to_power_band)).toEqual(['over_48_months', '24_to_48_months']);
  });
  it('the MW is the split by status, never the all-listings sum', () => {
    const h = answer(run(null), 'Compare Columbus vs Atlanta for a 50 MW AI data center').headline;
    expect(h).toContain('Columbus: 576 MW operational, 100 building, 500 planned.');
    expect(h).toContain('MW at verified sites.');
    expect(h).not.toContain('2,111');
    const f = factsFromStep('get_market_intel', run(null)[2].result, { market: 'columbus' });
    expect(f[0].text).toContain('576 MW operational'); expect(f[0].text).not.toContain('2,111');
  });
  it('says fiber and land when the question asks them, and only then', () => {
    const a = answer(run(null));
    expect(a.headline).toContain('500 planned; 1,632 fiber route miles; no local pauses.');
    expect(a.headline).toContain('60 planned; 3,200 fiber route miles; 14 local pauses.');
    expect(a.headline).toContain('MW at verified sites; fiber as of 2026-03-17; pauses on record within 40 miles; no land prices held.');
    // the lead text is cut at 600 characters: both markets, and what the figures count, fit before the source line
    const lead = planLeadText({ _entity: 'plan_execution', intent_class: 'market_comparison', executed: run(null), intent_answer: a, answer: a.headline });
    expect(lead).toContain('3,200 fiber route miles; 14 local pauses.'); expect(lead).toContain('fiber as of 2026-03-17');
    expect(a.evidence.join(' ')).toContain('Fiber in Atlanta'); expect(a.evidence.join(' ')).toContain('Land in Columbus');
    expect((a.facts || []).map((f) => f.text).join(' ')).toContain('1632 metro route miles');
    const b = answer(run(null), 'Compare Columbus vs Atlanta for a 50 MW AI data center');
    expect(`${b.headline} ${b.evidence.join(' ')}`).not.toMatch(/fiber|land price|asking price/i);
  });
  it('the fact header carries the band on both tiers', () => {
    const head = (ex) => buildPlanFactHeader({ _entity: 'plan_execution', intent_class: 'market_comparison', executed: ex });
    const txt = (h) => (typeof h === 'string' ? h : h.text || JSON.stringify(h));
    expect(txt(head(run(null)))).toContain('time to power over 48 months');
    expect(_scrubDcpiProse(txt(head(run([60.4, 36]))))).toBe(txt(head(run(null))));
  });
});

describe('the pieces', () => {
  it('band edges are the backend ones', () => {
    expect([23.9, 24, 48, 48.1, 0, null].map((m) => ttpBandOf({ time_to_power_months: m }))).toEqual(['under_24_months', '24_to_48_months', '24_to_48_months', 'over_48_months', null, null]);
    expect(ttpText(null, 'nonsense')).toBe(''); expect(verifiedMwText({})).toBe('');
  });
  it('reads fiber and land asks', () => {
    expect(asksFiber('dark fiber near Reno')).toBe(true); expect(asksLand('acreage near Reno')).toBe(true);
    expect(asksFiber('Compare Cleveland and Reno') || asksLand('Compare Cleveland and Reno')).toBe(false);
  });
  it('a held market loses the new band with its verdict', () => {
    const t = JSON.stringify(withKeylessHeldVerdicts({ structuredContent: { market_slug: 'dallas', state: 'TX', iso: 'ERCOT', verdict: 'CAUTION', time_to_power_band: '24_to_48_months' } }, { keyless: true, env: { DCHUB_DCPI_HOLD_KEYLESS: '1' } }));
    expect(t).toContain('dallas'); expect(t).not.toContain('24_to_48_months');
    const sc = { fact_header: 'ENTITY: Dallas (market) | ERCOT (ISO)\nSUMMARY: Time to power 24 to 48 months | Tracked 7,302 MW', intent_answer: { headline: 'Dallas: DCPI CAUTION, time to power 24 to 48 months (as of 2026-12-04). Columbus: DCPI AVOID, time to power over 48 months (as of 2026-12-04).' },
      executed: [{ result: { market: { id: 'dallas', name: 'Dallas' }, siting: { time_to_power: { band: '24_to_48_months' }, mw: { total_mw: 7302 } } } }] };
    const u = JSON.stringify(withKeylessHeldVerdicts({ structuredContent: sc }, { keyless: true, env: { DCHUB_DCPI_HOLD_KEYLESS: '1' } }));
    expect(u).not.toMatch(/24 to 48 months|24_to_48/); expect(u).toContain('7302'); expect(u).toContain('Columbus: DCPI AVOID, time to power over 48 months');
  });
  it('a market never takes the figures of a namesake in another state', () => {
    const ex = run(null); const t = JSON.parse(JSON.stringify(ex).replaceAll('"columbus"', '"portland-or"').replaceAll('"atlanta"', '"portland-me"'));
    const named = { ...CTX, named_markets: ['portland-or', 'portland-me'] };
    const a = JSON.stringify(buildIntentAnswer({ ...named, intent: Q }, t, new Map()));
    expect(a).toContain('576 MW'); expect(a).toContain('574 MW');
    const b = JSON.stringify(buildIntentAnswer({ ...named, intent: Q }, t.slice(0, 3), new Map()));   // Portland ME's own read is absent
    const h = JSON.parse(b).headline;
    expect(h).toMatch(/Portland, ME: DCPI AVOID \(as of/); expect(h).not.toMatch(/Portland, ME: 576/);
    expect(b).not.toContain('574 MW');
  });
  it('the header of a comparison with one held market keeps each market on its own figures', () => {
    const plan = (ex) => ({ _entity: 'plan_execution', intent_class: 'market_comparison', constraint_iso: ['ERCOT', 'PJM'], executed: ex });
    const ex = JSON.parse(JSON.stringify(run(null, true)).replaceAll('"atlanta"', '"dallas"').replaceAll('"Atlanta"', '"Dallas"'));
    const held = [ex[1], ex[0], ex[3], ex[2]]; for (const k of ['verdict', 'composite_score', 'time_to_power_band']) delete held[0].result[k];
    delete held[2].result.siting.time_to_power;
    const h = buildPlanFactHeader(plan(held));
    expect(h).toMatch(/ENTITY: Dallas \(market\) \| Columbus \(market\)/i);
    expect(h).toMatch(/SUMMARY: Dallas DCPI verdict not available \| columbus DCPI AVOID 17\.7\/100, time to power over 48 months/i);
    expect(h).not.toContain(' MW');
    // Step bodies left out of the plan: the answer's own rows are the reads.
    const bare = run(null).map(({ result, ...e }) => e);
    const b = buildPlanFactHeader({ ...plan(bare), intent_answer: answer(run([60.4, 36])) });
    expect(b).toMatch(/ENTITY: Columbus \(market\) \| Atlanta \(market\)/); expect(b).toMatch(/Atlanta DCPI AVOID 17\.7\/100, time to power 24 to 48 months \(modeled 36\)/);
  });
  it('the free trim keeps the public fiber, land and MW-by-status figures', () => {
    const t = trim(run(null)[2].result, 'get_market_intel');
    expect(t.fiber_land.fiber.route_miles).toBe(1632);
    expect(t.fiber_land.fiber.carriers.map((c) => c.route_miles)).toEqual([600, 500, 300, 232]);
    expect(t.siting.mw.verified.operational_mw).toBe(576);
  });
});
