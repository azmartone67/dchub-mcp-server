// Grok -> Brain 2026-12-04 (planner 5.82): "List pipeline projects in Williston ND, Midland-Odessa Texas and Upper Michigan"
// dropped Upper Michigan, and the Midland-Odessa count changed with the wording (1, "0 curated, 1 more reported", 30).
import { describe, it, expect } from 'vitest';
import { _planQuery } from '../server.mjs';
import { matchDcpiMarket, askedMarketName, marketArgName } from '../lib/dcpi-market-match.mjs';
import { buildNamedPipelineAnswer } from '../lib/cross-domain-answer.mjs';
import { buildCapacitySidesAnswer } from '../lib/pipeline-status.mjs';
import { factsFromStep } from '../lib/plan-step-facts.mjs';

const Q = 'List pipeline projects in Williston ND, Midland-Odessa Texas and Upper Michigan';
const pipes = (q) => _planQuery(q, {}).recommended_sequence.filter((s) => s.tool === 'get_pipeline').map((s) => s.args_hint);
const row = { project: 'Vistra campus — Midland, Texas', company: 'Vistra', status: 'construction', capacity: 486, confidence: 'reported', as_of: '2026-12-03', source_url: 'https://www.powermag.com/x' };
const MID = { success: true, data: [row], count: 1, total_count: 1, confidence_coverage: { curated_count: 0, reported_count: 1 } };
const NONE = { success: true, data: [], count: 0, total_count: 0 };
const ex = (step, args, result) => ({ step, tool: 'get_pipeline', args, status: 'executed', result });

describe('three places', () => {
  it('plans one read per place, Upper Michigan included', () => {
    expect(pipes(Q).map((a) => a.market_slug)).toEqual(['williston-nd', 'midland-tx', 'upper-michigan']);
    for (const n of ['Upper Michigan', "Michigan's Upper Peninsula", 'the Upper Peninsula of Michigan']) expect(matchDcpiMarket(`projects in ${n}`), n).toMatchObject({ kind: 'hit', slug: 'upper-michigan' });
  });
  it('says each place, by the name the question used', () => {
    const plan = _planQuery(Q, {});
    expect(plan.named_pipelines.asked_as).toEqual({ 'upper-michigan': 'Upper Michigan (Upper Peninsula MI)' });
    const a = buildNamedPipelineAnswer(plan.named_pipelines, [ex(1, { market_slug: 'williston-nd' }, MID), ex(2, { market_slug: 'midland-tx' }, MID), ex(3, { market_slug: 'upper-michigan' }, NONE)], new Map());
    expect(a.headline).toContain('Williston, ND: 1 pipeline project');
    expect(a.headline).toContain('Midland–Odessa: 1 pipeline project');
    expect(a.headline).toContain('Upper Michigan (Upper Peninsula MI): 0 pipeline projects');
  });
  it('names a market by its display name unless the question used another', () => {
    expect(askedMarketName('projects in Midland-Odessa Texas', 'midland-tx')).toBe('Midland–Odessa');
    expect(askedMarketName('projects in Midland TX', 'midland-tx')).toBe('Midland–Odessa');
    expect(askedMarketName('projects in the Permian Basin', 'midland-tx')).toBe('Permian Basin (Midland–Odessa)');
    expect(askedMarketName('projects in DFW', 'dallas')).toBe('DFW (Dallas)');
    expect(marketArgName('midland-tx')).toBe('Midland–Odessa');
    expect(marketArgName('Northern Virginia')).toBe('Northern Virginia');
  });
});

describe('one Midland-Odessa count in every phrasing', () => {
  it('reads the same market, with no country beside it', () => {
    for (const q of ['Pipeline projects in Midland-Odessa', 'List data center pipeline projects in Midland Texas', 'What data center projects are in Odessa TX?',
      'List pipeline projects in Midland-Odessa Texas', 'How many data center projects are in the Midland-Odessa pipeline?']) {
      const a = pipes(q)[0];
      expect(a.market, q).toBe('midland-tx');
      expect(a.country, q).toBeUndefined();
      expect(a.state, q).toBeUndefined();
    }
    expect(pipes('List planned data center projects over 500 MW in Texas')[0]).toMatchObject({ country: 'US', state: 'TX' });
  });
  it('counts 1 project, never "0 curated", and does not call an all-stages read "under construction"', () => {
    const e = [ex(1, { market: 'midland-tx' }, MID)];
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity' }, e, null);
    expect(a.headline).toContain('Named Midland–Odessa data-center projects (1 on record)');
    const fact = JSON.stringify(factsFromStep('get_pipeline', MID, { market: 'midland-tx' }));
    for (const s of [a.headline, fact]) {
      expect(s).toContain('Midland–Odessa data-center pipeline: 1 project on record, reported in a linked news article');
      expect(s).not.toMatch(/0 curated|Under construction: Midland/);
    }
  });
  it('a place with no project on record says so', () => {
    const a = buildCapacitySidesAnswer({ intent_class: 'dc_capacity' }, [ex(1, { market: 'upper-michigan' }, NONE)], null);
    expect(a.headline).toMatch(/^No named project in record: no Upper Peninsula MI data-center project/);
    expect(a.evidence.join(' ')).not.toContain('get_market_intel');
  });
});
