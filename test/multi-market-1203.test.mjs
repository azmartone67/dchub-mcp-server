// Grok 2026-12-03 (planner 5.75): every named market is read and said; a state with no market gives a direction;
// a keyless DCPI ranking leaves held markets out; a queue date says both days.
import { describe, it, expect, afterEach } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { queueDatePhrase } from '../lib/queue-data-words.mjs';
import { dropHeldRankRows, keylessRankingHoldOn } from '../lib/dcpi-hold-verdicts.mjs';
import { verdictContext } from '../lib/site-verdict.mjs';
import { _planQuery } from '../server.mjs';

const Q2 = 'Where can I find 50 MW of available power near Columbus OH or Dallas TX, and what are the DCPI verdicts?';
const steps = (q) => _planQuery(q, {}).recommended_sequence;
const cards = (q) => steps(q).filter((s) => s.tool === 'get_market_dcpi_rank').map((s) => s.args_hint.market_slug);
const arg = (q, tool, k) => (steps(q).find((s) => s.tool === tool) || { args_hint: {} }).args_hint[k];
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', result });
const card = (slug, verdict) => ex(3, 'get_market_dcpi_rank', { market_slug: slug }, { market_slug: slug, verdict, composite_score: 20, as_of: '2026-12-03' });
afterEach(() => { delete process.env.DCHUB_MULTI_MARKET_PLAN; delete process.env.DCHUB_DCPI_HOLD_KEYLESS; });

describe('the plan', () => {
  it('reads one card per named market and holds the queue to their grids', () => {
    expect(cards(Q2)).toEqual(['columbus', 'dallas']);
    expect(arg(Q2, 'get_refined_queue', 'iso')).toBe('PJM,ERCOT');
    expect(arg(Q2, 'get_retirement_headroom', 'region_iso')).toBe('PJM,ERCOT');
  });
  it('reads the state\'s reference market when only a state is named', () => {
    expect(cards('How long to get power for 100 MW in Ohio')).toEqual(['columbus']);
    expect(cards('find 100 MW in Virginia')).toEqual(['northern-virginia']);
    for (const q of ['find 50 MW in Loudoun County Virginia', 'find 100 MW in Ohio or Georgia', 'How long to get 100 MW in Newark Ohio', 'Find land for a 250 MW data center in Illinois', 'find 100 MW near Smalltown, Ohio'])
      expect(cards(q).every((m) => m.startsWith('<')), q).toBe(true);
  });
  it('goes back to one card with the kill switch', () => {
    process.env.DCHUB_MULTI_MARKET_PLAN = '0';
    expect(cards(Q2)).toHaveLength(1);
    expect(cards('How long to get power for 100 MW in Ohio')[0]).toMatch(/^</);
  });
});

describe('the lead', () => {
  const ans = (c, s) => buildIntentAnswer({ intent: Q2, intent_class: 'capacity_search', requested_mw: 50, constraint_iso: ['PJM', 'ERCOT'], states: ['OH', 'TX'], named_markets: ['columbus', 'dallas'], ...c }, s);
  it('says every named market, and one with no card is not scored', () => {
    expect(ans({}, [card('columbus', 'AVOID'), card('dallas', 'CAUTION')]).headline)
      .toMatch(/Columbus \(PJM\) and Dallas \(ERCOT\)\. Columbus: DCPI AVOID.*\. Dallas: DCPI CAUTION/);
    const a = ans({}, [card('columbus', 'AVOID')]);
    expect(a.headline).toContain('Dallas: not scored in this answer.');
    expect(a.not_established).toContain('Dallas: not scored in this answer.');
    expect(a.markets.map((m) => m.market_slug)).toEqual(['columbus']);
  });
  it('calls a reference market by name and never a statewide verdict', () => {
    const o = (c) => buildIntentAnswer({ intent: 'How long to get power for 100 MW in Ohio', intent_class: 'capacity_search', requested_mw: 100,
      constraint_iso: ['PJM'], states: ['OH'], ...c }, [card('columbus', 'AVOID')]).headline;
    expect(o({ state_anchor: 'columbus' })).toContain("Direction: DCPI AVOID in Columbus, DC Hub's reference market for OH (as of 2026-12-03); not a statewide verdict.");
    expect(o({})).not.toContain('reference market');
  });
});

it('a queue date says when it was collected and how old the oldest report is', () => {
  const p = (src, got) => ({ freshness_by_iso: { CAISO: { source_as_of: src, last_refreshed: got } } });
  expect(queueDatePhrase(p('2026-07-16', '2026-12-03T04:00:00Z'), '2026-07-16')).toBe('queue data collected 2026-12-02, oldest report dated 2026-07-16');   // 04:00Z is the evening before in Phoenix
  expect(queueDatePhrase(p('2026-12-03', '2026-12-03T04:00:00Z'), '2026-12-03')).toBe('queue data as of 2026-12-03');
});

describe('a keyless DCPI ranking', () => {
  const row = (metro_slug, state, iso, rank) => ({ metro_slug, state, iso, rank });
  const body = () => ({ results: [row('midland-tx', 'TX', 'ERCOT', 1), row('cheyenne', 'WY', 'WECC', 2), row('phoenix', 'AZ', 'WECC', 3), row('kansas-city', 'MO', 'SPP', 4), row('columbus', 'OH', 'PJM', 5)], result_count: 5 });
  it('leaves held markets out before the limit, renumbers, and says how many', () => {
    const d = dropHeldRankRows(body(), 2);
    expect(d.results.map((r) => [r.metro_slug, r.rank])).toEqual([['cheyenne', 1], ['kansas-city', 2]]);
    expect(d.markets_left_out.count).toBe(2);
    expect(d.result_count).toBe(2);
  });
  it('keeps the rows when every one is held', () => {
    const d = dropHeldRankRows({ results: body().results.slice(0, 1) }, 5);
    expect(d.results).toHaveLength(1);
    expect(d.markets_left_out).toBeUndefined();
  });
  it('applies only to a keyless ai_ready ranking with the hold on', () => {
    const on = { DCHUB_DCPI_HOLD_KEYLESS: '1' };
    expect(keylessRankingHoldOn({ criteria: 'ai_ready' }, true, on)).toBe(true);
    expect(keylessRankingHoldOn({ criteria: 'ai_ready' }, false, on)).toBe(false);
    expect(keylessRankingHoldOn({ criteria: 'cheapest' }, true, on)).toBe(false);
    expect(keylessRankingHoldOn({ criteria: 'ai_ready' }, true, {})).toBe(false);
  });
});

it('the market verdict says what it does to the overall site read', () => {
  const v = (verdict) => verdictContext({ market: 'Ashburn', slug: 'ashburn', verdict });
  expect(v('AVOID')).toContain('caps the overall site read at "Challenging site"');
  expect(v('CAUTION')).toContain('at "Viable site"');
  expect(v('BUILD')).not.toContain('caps');
  expect(verdictContext(null)).not.toContain('caps');
});

describe('an outlook that names two markets (5.76)', () => {
  const Q = 'What is the DCPI verdict for Phoenix and Atlanta';
  afterEach(() => { delete process.env.DCHUB_PLANNER_DCPI_CLASSIFY_FIX; });
  it('reads one card per named market and leaves nothing unresolved', () => {
    process.env.DCHUB_PLANNER_DCPI_CLASSIFY_FIX = '1';
    for (const q of [Q, 'Is Phoenix or Atlanta a good place to build']) {
      const p = _planQuery(q, {});
      expect(p.intent_class, q).toBe('market_outlook');
      expect(p.recommended_sequence.map((s) => [s.step, s.tool, s.args_hint.market_slug]), q)
        .toEqual([[1, 'get_market_dcpi_rank', 'phoenix'], [2, 'get_market_dcpi_rank', 'atlanta']]);
      expect(p.unresolved, q).toBeUndefined();
    }
  });
  it('stays unresolved past four markets, for a name two markets share, and with the kill switch', () => {
    const five = _planQuery('power outlook for Atlanta, Phoenix, Dallas, Columbus and Chicago', {});
    expect(five.unresolved && five.unresolved.kind).toBe('multiple_markets');
    expect(_planQuery('outlook for Portland', {}).unresolved.kind).toBe('market_ambiguous');
    process.env.DCHUB_MULTI_MARKET_PLAN = '0';
    expect(_planQuery('Is Phoenix or Atlanta a good place to build', {}).unresolved.kind).toBe('multiple_markets');
  });
  const ans = (c, s) => buildIntentAnswer({ intent: Q, intent_class: 'market_outlook', named_markets: ['phoenix', 'atlanta'], ...c }, s);
  it('says each market, and a held one as not available without a key', () => {
    expect(ans({}, [card('phoenix', 'CAUTION'), card('atlanta', 'AVOID')]).headline)
      .toMatch(/^Phoenix: DCPI CAUTION \(as of 2026-12-03\)\. Atlanta: DCPI AVOID \(as of 2026-12-03\)\./);
    process.env.DCHUB_DCPI_HOLD_KEYLESS = '1';
    const k = ans({ keyless: true }, [ex(1, 'get_market_dcpi_rank', { market_slug: 'phoenix' }, { market_slug: 'phoenix' }), card('atlanta', 'AVOID')]);
    expect(k.headline).toMatch(/^Phoenix: DCPI verdict not available for this market right now\. Atlanta: DCPI AVOID/);
    expect(k.markets.map((m) => m.market_slug)).toEqual(['atlanta']);
    expect(ans({ named_markets: ['phoenix', 'atlanta', 'dallas', 'columbus', 'chicago'] }, [card('atlanta', 'AVOID')])?.headline || '').not.toContain('not scored in this answer');
  });
});
