// Grok 2026-12-03 8:20 PM recheck, planner 5.78.
import { describe, it, expect } from 'vitest';
import { _planQuery } from '../server.mjs';
import { buildNamedPipelineAnswer, marketIntelFact, placePipelineLine } from '../lib/cross-domain-answer.mjs';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { planLeadText } from '../lib/plan-lead-text.mjs';
import { marketIntelFacts, pipelineMatched } from '../lib/plan-step-facts.mjs';
import { pipelineFallbackState } from '../lib/multi-market.mjs';
import { matchDcpiMarket } from '../lib/dcpi-market-match.mjs';

const pipes = (q) => _planQuery(q, {}).recommended_sequence.filter((s) => s.tool === 'get_pipeline').map((s) => s.args_hint.market_slug || s.args_hint.state || null);
const THREE = ['midland-tx', 'upper-michigan', 'williston-nd'];
const row = (project, status = 'announced') => ({ project, status });
const ex = (step, market_slug, result, extra = {}) => ({ step, tool: 'get_pipeline', args: { market_slug }, status: 'executed', result, ...extra });

describe('a project question that names several markets reads each one', () => {
  it.each([
    ['Pipeline projects in Midland TX, Upper Peninsula MI and Williston ND', THREE],
    ['Which data center projects are planned in Midland TX, Upper Peninsula MI and Williston ND?', THREE],
    ['pipeline projects in Midland Texas, the Upper Peninsula of Michigan and Williston North Dakota', THREE],
    ['What data center projects are in Midland, the Upper Peninsula and Williston?', THREE],
    ['What data center projects are in the pipeline in Columbus OH or Dallas TX?', ['columbus', 'dallas']],
    ['List the biggest data center projects planned in Dallas and Atlanta', ['dallas', 'atlanta']],
    ['Pipeline projects in Oslo and Stockholm', ['oslo', 'stockholm']],
  ])('%s', (q, want) => { expect(pipes(q)).toEqual(want); });
  it('keeps the stage and size the question asked', () => {
    const p = _planQuery('List the biggest data center projects planned in Dallas and Atlanta', {});
    expect(p.recommended_sequence[0].args_hint).toMatchObject({ status: 'announced', min_capacity_mw: 100 });
  });
  it('a place it cannot match, or past the cap, is said and never read as another', () => {
    const p = _planQuery('Pipeline projects in Columbus GA and Midland TX', {});
    expect(p.named_pipelines).toMatchObject({ markets: ['midland-tx'], not_matched: ['Columbus, GA'] });
    expect(_planQuery('Pipeline projects in Midland TX, Dallas TX, Houston TX, Austin TX, Phoenix AZ', {}).named_pipelines)
      .toMatchObject({ markets: ['midland-tx', 'dallas', 'houston', 'austin'], over: ['phoenix'] });
  });
  it('one market, and states, keep their plans', () => {
    expect(_planQuery('Pipeline projects in Midland TX', {}).named_pipelines).toBeUndefined();
    expect(pipes('Pipeline projects in Texas and Ohio')).toEqual(['TX', 'OH']);
  });
  it('a region gives way only to a metro inside it', () => {
    expect(matchDcpiMarket('Midland, West Texas')).toMatchObject({ kind: 'hit', slug: 'midland-tx' });
    expect(matchDcpiMarket('Appalachia and Columbus OH').markets.map((m) => m.slug)).toEqual(['appalachia-coal', 'columbus']);
  });
  it('the state read next is a US state', () => {
    expect(['upper-michigan', 'northern-virginia', 'frankfurt', 'mumbai', 'kansas-city'].map(pipelineFallbackState)).toEqual(['MI', 'VA', null, null, null]);
  });
});

describe('the answer', () => {
  const run = [ex(1, 'midland-tx', { data: [row('Frontier', 'construction')], count: 1 }),
    { ...ex(2, 'upper-michigan', { data: [row('Holt')], count: 6 }), args: { state: 'MI', limit: 10 }, scope_widened: { widened_from: 'upper-michigan', to: 'MI' } }];
  it('says every place in order, its state when it has none, and what was not read', () => {
    const a = buildNamedPipelineAnswer({ markets: THREE, over: ['phoenix'], not_matched: ['Columbus, GA'] }, run, new Map());
    expect(a.headline).toBe('Midland–Odessa: 1 pipeline project, e.g. Frontier (construction). '
      + 'Upper Peninsula MI: no pipeline projects on record; MI: 6. '
      + 'Williston, ND: pipeline not read in this run. Phoenix: not read (one plan reads 3 markets); ask for it on its own. '
      + 'Columbus, GA: not matched to one market DC Hub tracks, so its pipeline was not read.');
  });
  it('two short places keep the full lines', () => {
    expect(buildNamedPipelineAnswer({ markets: THREE.slice(0, 2) }, run, new Map()).headline).toBe('Midland–Odessa: 1 pipeline project on record, for example Frontier (construction) (DC Hub pipeline). '
      + 'Upper Peninsula MI: 0 pipeline projects on record in the metro; MI state-level: 6 projects, for example Holt (announced) (DC Hub pipeline).');
  });
  it('the answer text reaches the last place, with the project names served live', () => {
    const live = [ex(1, 'midland-tx', { data: [row('Vistra, Diamondback, and Helix Digital Infrastructure — Midland, Texas', 'construction')], count: 1, total_count: 1, last_updated: '2026-12-04T05:58:48' }),
      { ...ex(2, 'upper-michigan', { data: [row('Lighthouse Sustainability — Holt, Michigan'), row('Hyperscale Data signs 20MW capacity agreement with a customer')], count: 6, total_count: 6, last_updated: '2026-12-04T05:58:48' }), args: { state: 'MI', limit: 10 }, scope_widened: { widened_from: 'upper-michigan', to: 'MI' } },
      ex(3, 'williston-nd', { data: [row('Western Dakota Infrastructure — Williston, North Dakota')], count: 1, total_count: 1, last_updated: '2026-12-04T05:58:48' })];
    const a = buildNamedPipelineAnswer({ markets: THREE }, live, new Map());
    expect(JSON.stringify(a)).not.toContain('"short"');
    expect(a.evidence.join(' ')).toContain('for example Lighthouse Sustainability');
    const lead = planLeadText({ _entity: 'plan_execution', intent: 'q', executed: live, intent_answer: a });
    expect(lead).toContain('Midland–Odessa: 1 pipeline project, e.g. Vistra, Diamondback, and Helix Digital… (construction).');
    expect(lead).toContain('Williston, ND: 1 pipeline project, e.g. Western Dakota Infrastructure');
  });
  it('counts every match, not the page read', () => {
    const p = { data: Array.from({ length: 10 }, (_, i) => row('p' + i)), count: 10, total_count: 25 };
    expect(placePipelineLine({ tool: 'get_pipeline', args: { state: 'TX', status: 'announced' }, p, widened: { widened_from: 'midland-tx', to: 'TX' } }).text).toContain('TX state-level: 25 announced pipeline projects');
    expect(pipelineMatched({ count: 4, total_count: 25, completion_filter: {} })).toBe(4);
    expect(pipelineMatched({ count: null })).toBe(null);
  });
  it('no plan of this kind, no answer', () => { expect(buildNamedPipelineAnswer(undefined, run, new Map())).toBe(null); });
  it('three rows of a preview are not three on record', () => {
    const p = { data: [row('a'), row('b'), row('c')], count: null, trial_preview: true };
    expect(placePipelineLine({ tool: 'get_pipeline', args: { market_slug: 'dallas' }, p }).text).toContain('Dallas: 3 pipeline projects shown in this preview');
    expect(placePipelineLine({ tool: 'get_pipeline', args: { market_slug: 'dallas' }, p: { ...p, data: [row('a')] } }).text).toContain('1 pipeline project on record');
  });
  it('a read filtered by stage or size says so in its count', () => {
    const say = (args, data, widened) => placePipelineLine({ tool: 'get_pipeline', args, p: { data, count: data.length }, ...(widened ? { widened: { widened_from: 'midland-tx', to: 'TX' } } : {}) }).text;
    expect(say({ market_slug: 'midland-tx', status: 'announced' }, [])).toContain('0 announced pipeline projects on record');
    expect(say({ market_slug: 'midland-tx', status: 'construction' }, [row('a')])).toContain('1 under-construction pipeline project on record');
    expect(say({ state: 'TX', status: 'announced', min_capacity_mw: 100 }, [row('a')], true))
      .toContain('0 announced pipeline projects of 100 MW or more on record in the metro; TX state-level: 1 announced pipeline project of 100 MW or more, for example a');
  });
});

it('market data says the Phoenix day, and its as_of is that day', () => {
  const p = { market: { name: 'Columbus' }, as_of: '2026-12-04T03:14:10.410Z', stats: { facility_count: 112, total_power_mw: 2111, mw_reporting_count: 12 } };
  for (const f of [marketIntelFacts(p, {})[0], marketIntelFact({ tool: 'get_market_intel', step: 1, args: {}, p })[0]]) {
    expect(f.text).toContain('(DC Hub market data, as of 2026-12-03).');
    expect(f.as_of).toBe('2026-12-03');
  }
});

it('an outlook line says the Phoenix day of the card, after Phoenix midnight too', () => {
  // computed 23:16 in Phoenix on 12-03, read the next day: the no-future-day pass no longer hides a UTC day (5.81)
  const card = (market_slug, market_name) => ({ market_slug, market_name, verdict: 'AVOID', composite_score: 17, computed_at: '2026-12-04T06:16:21.272965+00:00', provenance: { as_of: '2026-12-04T06:16:21.272965+00:00' } });
  const steps = [['columbus', 'Columbus'], ['atlanta', 'Atlanta']].map(([m, n], i) => ({ step: i + 1, tool: 'get_market_dcpi_rank', status: 'executed', args: { market_slug: m }, result: card(m, n) }));
  const a = buildIntentAnswer({ intent: 'Columbus or Atlanta for 20 MW', intent_class: 'market_outlook', named_markets: ['columbus', 'atlanta'] }, steps, new Map(), Date.parse('2026-12-04T07:21:00Z'));
  expect(a.headline).toContain('Columbus: DCPI AVOID (as of 2026-12-03).');
  expect(a.markets.map((m) => m.as_of)).toEqual(['2026-12-03', '2026-12-03']);
  expect(JSON.stringify(a)).not.toContain('2026-12-04');
});
