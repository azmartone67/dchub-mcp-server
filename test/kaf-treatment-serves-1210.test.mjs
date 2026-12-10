// Grok -> Brain key retention 2026-12-09, fix 6 (owner yes 2026-12-10). The answer-first treatment arm served 0 of 17
// seated calls in production (funnel keyless_answer_first, 2026-11-28..12-02) and its rows did not say why.
//  1. each seated, unserved call carries params._kaf_skip (status:<gate status> | no_query | no_facts | no_answer |
//     not_reached), next to _kaf_arm, so the funnel can name the cause per arm;
//  2. a served answer's pending wall hits are retired BEFORE the wall row flushes (they flushed first, so every served
//     answer was still counted as a wall);
//  3. DCHUB_WALL_OFFER_NO_PRICE=1 (default OFF) drops offer.price_usd from the analyze_site gated preview.
// No network: the facts read points at a closed port, so a query that needs facts reads 'no_facts'.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import * as K from '../lib/keyless-answer-first.mjs';
import * as G from '../lib/gated-preview.mjs';

let S;
const SRC = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
beforeAll(async () => { process.env.DCHUB_API_BASE = 'http://127.0.0.1:1'; S = await import('../server.mjs'); }, 60000);
afterEach(() => { delete process.env[K.KAF_FLAG]; });

const preview = () => ({ isError: false, content: [{ type: 'text', text: 'preview' }], structuredContent: { preview_is_partial: true, iso: 'PJM' } });
const seated = (over = {}) => ({ _kafSeat: { arm: 'treatment', tool: 'get_grid_intelligence' }, ...over });

describe('1. the skip reason', () => {
  it('a kept status names the status', async () => {
    const c = seated({ _wallStatus: 'anon_hard_wall' });
    await S._keylessAnswerFirstStep(preview(), 'get_grid_intelligence', { iso: 'PJM' }, c);
    expect(c._kafSkip).toBe('status:anon_hard_wall');
  });
  it('args that map to no published fact: no_query', async () => {
    const c = seated();
    await S._keylessAnswerFirstStep(preview(), 'get_grid_intelligence', {}, c);
    expect(c._kafSkip).toBe('no_query');
  });
  it('facts unreadable: no_facts', async () => {
    S._kafFactsMemoForTest.clear();
    const c = seated();
    await S._keylessAnswerFirstStep(preview(), 'get_grid_intelligence', { iso: 'PJM' }, c);
    expect(c._kafSkip).toBe('no_facts');
  });
  it('CONTROL the holdout arm is never given a skip reason', async () => {
    const c = { _kafSeat: { arm: 'holdout', tool: 'get_grid_intelligence' }, _wallStatus: 'anon_hard_wall' };
    await S._keylessAnswerFirstStep(preview(), 'get_grid_intelligence', { iso: 'PJM' }, c);
    expect(c._kafSkip).toBeUndefined();
  });
  it('the row carries _kaf_skip right after _kaf_arm; a served row carries none', () => {
    const row = () => ({ row: { tool: 'get_grid_intelligence', status: 'anon_daily_cap', params: { iso: 'PJM' } } });
    const c = { _heldTrackRows: [row()] };
    S._kafTagRows(c, 'get_grid_intelligence', { arm: 'treatment', skip: 'no_query' });
    expect(Object.keys(c._heldTrackRows[0].row.params).slice(0, 2)).toEqual([K.KAF_ARM_FIELD, '_kaf_skip']);
    expect(c._heldTrackRows[0].row.params._kaf_skip).toBe('no_query');
    const d = { _heldTrackRows: [row()] };
    S._kafTagRows(d, 'get_grid_intelligence', { arm: 'treatment', status: K.KAF_STATUS });
    expect(d._heldTrackRows[0].row.params._kaf_skip).toBeUndefined();
    expect(d._heldTrackRows[0].row.status).toBe(K.KAF_STATUS);
  });
  it('_kafFinish: a seated treatment call the step never reached reads not_reached', () => {
    const c = { _kafSeat: { arm: 'treatment', tool: 'rank_markets' }, _kafServed: false,
      _heldTrackRows: [{ row: { tool: 'rank_markets', status: 'ok', params: {} } }] };
    S._kafFinish(c, 'rank_markets');
    expect(c._heldTrackRows[0].row.params._kaf_skip).toBe('not_reached');
  });
});

describe('2. order in the finally block', () => {
  it('_kafFinish runs before _finishWallRow', () => {
    const i = SRC.indexOf('if (c && c._kafSeat) _kafFinish(c, name);');
    const j = SRC.indexOf('_finishWallRow(c, name, _final);   // C3');
    expect(i).toBeGreaterThan(0);
    expect(SRC.indexOf('if (c && c._kafSeat) _kafFinish(c, name);', i + 1)).toBe(-1);
    expect(i).toBeLessThan(j);
  });
});

describe('3. offer.price_usd', () => {
  it('flag on drops it; CONTROL flag off keeps today\'s offer', () => {
    expect(G.offerNoPriceOn({ DCHUB_WALL_OFFER_NO_PRICE: '1' })).toBe(true);
    expect(G.offerNoPriceOn({})).toBe(false);
    const w = () => ({ isError: true, content: [{ type: 'text', text: 'x' }],
      structuredContent: { unlock_kind: 'email', human_url: 'https://dchub.cloud/u/abcdef', error: 'pro_required', required_plan: 'pro' } });
    expect(G.gatedPreviewStep(w(), 'analyze_site', {}, { env: { DCHUB_WALL_OFFER_NO_PRICE: '1' } }).structuredContent.offer)
      .toEqual({ card_required: false });
    expect(G.gatedPreviewStep(w(), 'analyze_site', {}, { env: {} }).structuredContent.offer)
      .toEqual({ price_usd: 0, card_required: false });
  });
});
