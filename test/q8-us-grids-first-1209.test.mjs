// Grok MCP benchmark re-run 2026-12-08, q8 ("Which ISO has the shortest time to power right now?"): keyless, the
// scoreboard is cut to 3 rows sorted greenest first worldwide. Evening 12-08 those were ONS, BPA, NGESO, so the plan
// ranked nothing. A US grid-ranking plan now asks for the US rows with a DCPI BUILD rate first.
import { describe, it, expect } from 'vitest';
import { usGridsFirst, rankUsGrids, US_GRIDS_FIRST_ORDER } from '../lib/grid-ranking.mjs';
import { _usGridsFirstFromRequest, US_GRIDS_FIRST_HEADER, _scoreboardOut } from '../server.mjs';

const d = (r, b, t) => ({ build_rate_pct: r, build_markets: b, total_markets: t, avg_queue_wait_months: null,
  _locked_fields: ['avg_queue_wait_months'], as_of: '2026-12-08T06:00:00Z' });
// live keyless order 2026-12-09 04:41Z (greenest first), with the US rows' DCPI aggregates
const EVENING = () => ({ ranked_by: 'renewable_share_pct', grids: [
  { iso: 'ONS', country: 'BR' }, { iso: 'BPA', country: 'US' }, { iso: 'NGESO', country: 'GB' },
  { iso: 'CAISO', country: 'US', dcpi_detail: d(14.3, 2, 14) }, { iso: 'SPP', country: 'US', dcpi_detail: d(91.7, 11, 12) },
  { iso: 'PJM', country: 'US', dcpi_detail: d(30, 3, 10) }, { iso: 'EU_DE_LU', country: 'EU' }] });
const first3 = (sb) => ({ ...sb, grids: sb.grids.slice(0, 3) });   // what the keyless preview keeps

describe('q8: a 3-row preview holds the rows the ranking reads', () => {
  it('without the plan order the evening preview ranks nothing (the live failure)', () => {
    expect(rankUsGrids(first3(EVENING())).rows).toHaveLength(0);
  });
  it('with it: SPP, PJM, CAISO by BUILD rate, every row kept, nothing added', () => {
    const o = usGridsFirst(EVENING());
    expect(o.grids.map((g) => g.iso)).toEqual(['SPP', 'PJM', 'CAISO', 'BPA', 'ONS', 'NGESO', 'EU_DE_LU']);
    expect(o.grids).toHaveLength(EVENING().grids.length);
    expect(o.plan_row_order).toBe(US_GRIDS_FIRST_ORDER);
    expect(rankUsGrids(first3(o)).rows.map((r) => [r.rank, r.iso, r.reason.value])).toEqual([[1, 'SPP', 91.7], [2, 'PJM', 30], [3, 'CAISO', 14.3]]);
    // the fields are the ones every caller gets: a locked field stays locked
    expect(o.grids[0].dcpi_detail._locked_fields).toEqual(['avg_queue_wait_months']);
  });
  it('a withheld BUILD rate is not put first', () => {
    const sb = EVENING();
    sb.grids[4].dcpi_detail = { ...sb.grids[4].dcpi_detail, _locked_fields: ['build_rate_pct'] };
    expect(usGridsFirst(sb).grids.slice(0, 2).map((g) => g.iso)).toEqual(['PJM', 'CAISO']);
  });
  it('only a loopback step may ask for that order', () => {
    const rq = (ip) => ({ socket: { remoteAddress: ip }, headers: { [US_GRIDS_FIRST_HEADER]: '1' } });
    expect(_usGridsFirstFromRequest(rq('127.0.0.1'))).toBe(true);
    expect(_usGridsFirstFromRequest(rq('203.0.113.9'))).toBe(false);
  });
  it('_scoreboardOut reorders only when asked, and the text block matches', async () => {
    const res = () => ({ content: [{ type: 'text', text: '{}' }], structuredContent: EVENING() });
    const c = { tier: 'pro', api_key: 'k' };
    const plain = await _scoreboardOut(res(), c, false);
    expect(plain.structuredContent.grids[0].iso).toBe('ONS');
    const asked = await _scoreboardOut(res(), c, true);
    expect(asked.structuredContent.grids[0].iso).toBe('SPP');
    expect(JSON.parse(asked.content[0].text).grids[0].iso).toBe('SPP');
  });
});
