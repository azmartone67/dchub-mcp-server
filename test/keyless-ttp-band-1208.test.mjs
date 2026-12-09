// Owner 2026-12-08 (MCP health benchmark item 1): a keyless execute_plan answer whose time to power is withheld says the
// ISO's coarse range (lib/keyless-ttp-band.mjs). Shapes are the live 2026-12-08 keyless answers for
// "time to power for 100 MW in Northern Virginia" (q2) and "... 50 MW in Phoenix ..." (q1).
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { wantsBand, isoTtpRow, withKeylessTtpBand, planIso, keylessTtpBandOn } from '../lib/keyless-ttp-band.mjs';
import { TTP_WITHHELD } from '../lib/intent-answers.mjs';

const HOLD = { held_isos: ['ERCOT', 'MISO'], held_states: ['AZ'] };
const q2 = {
  headline: `Time to 100 MW of power for Northern Virginia (PJM) is not measurable from this run. ${TTP_WITHHELD} VA-wide queue rows returned (not limited to Northern Virginia) sit in Campbell County (1).`,
  not_established: ['No time-to-power figure for Northern Virginia (PJM): time-to-power and queue wait are withheld at this access level (the timing steps ran as previews).'],
};
const q2steps = [{ tool: 'get_grid_intelligence', args: { iso: 'PJM' } }, { tool: 'get_interconnection_queue', args: { iso: 'PJM' } },
  { tool: 'get_refined_queue', args: { iso: 'PJM', min_mw: 100, state: 'VA' } }, { tool: 'get_market_intel', args: { market: 'northern-virginia' } }];
const CMP = { isos: [{ iso: 'PJM', avg_time_to_power_months: 50.5, as_of: '2026-12-08T06:00:00Z' }, { iso: 'SPP', avg_time_to_power_months: 24.0 }] };

afterEach(() => { delete process.env.DCHUB_KEYLESS_TTP_BAND; });

describe('keyless coarse time to power', () => {
  it('Northern Virginia on PJM: the withheld sentence becomes the PJM range; exact months stay withheld', () => {
    const iso = wantsBand(q2, q2steps, HOLD);
    expect(iso).toBe('PJM');
    const out = withKeylessTtpBand(q2, iso, isoTtpRow(CMP, iso));
    expect(out.headline).not.toContain(TTP_WITHHELD);
    expect(out.headline).toContain('Time to 100 MW of power for Northern Virginia (PJM), coarse range: 48 months or more (PJM DCPI average time to power, ISO-wide, as of 2026-12-08); the exact months, sub-scores and rows are withheld at this access level.');
    expect(out.headline).not.toContain('50.5');
    expect(JSON.stringify(out)).not.toContain('50.5');
    expect(out.time_to_power_band).toMatchObject({ iso: 'PJM', band: '48+ mo', scope: 'iso', as_of: '2026-12-08' });
    expect(out.not_established[0]).toContain('only the PJM-wide coarse range is shown');
  });
  it('the band contains the paid figure at each edge', () => {
    for (const [m, said] of [[23.9, 'under 24 months'], [24, '24 to 48 months'], [47.9, '24 to 48 months'], [48, '48 months or more']]) {
      const out = withKeylessTtpBand(q2, 'PJM', { months: m, as_of: null });
      expect(out.headline).toContain(`coarse range: ${said} (PJM`);
    }
  });
  it('Phoenix (AZ, held state, WECC): no band', () => {
    const q1steps = [{ tool: 'get_power_availability_timeline', args: { state: 'AZ', mw: 50 } }, { tool: 'get_refined_queue', args: { state: 'AZ', min_mw: 50 } }];
    expect(wantsBand({ headline: `x. ${TTP_WITHHELD}` }, q1steps, HOLD)).toBeNull();
    // held state with an RTO step still none
    expect(wantsBand({ headline: `x. ${TTP_WITHHELD}` }, [{ tool: 'get_refined_queue', args: { iso: 'CAISO', state: 'AZ' } }], HOLD)).toBeNull();
  });
  it('a held ISO (ERCOT) and two ISOs: no band', () => {
    expect(wantsBand({ headline: `x. ${TTP_WITHHELD}` }, [{ args: { iso: 'ERCOT' } }], HOLD)).toBeNull();
    expect(planIso([{ args: { iso: 'PJM' } }, { args: { iso: 'MISO' } }])).toBeNull();
  });
  it('no withheld sentence, no ISO value, or a non-numeric value: unchanged (no guessed band)', () => {
    expect(wantsBand({ headline: 'PJM time to power 50 months.' }, q2steps, HOLD)).toBeNull();
    expect(withKeylessTtpBand(q2, 'PJM', isoTtpRow({ isos: [{ iso: 'PJM', avg_time_to_power_months: null }] }, 'PJM'))).toBe(q2);
    expect(withKeylessTtpBand(q2, 'PJM', isoTtpRow(null, 'PJM'))).toBe(q2);
  });
  it('DCHUB_KEYLESS_TTP_BAND=0 turns it off', () => {
    expect(keylessTtpBandOn({})).toBe(true);
    expect(keylessTtpBandOn({ DCHUB_KEYLESS_TTP_BAND: '0' })).toBe(false);
  });
  it('server.mjs wires it on /mcp only, behind the flag, after the answer is composed', () => {
    const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const i = src.indexOf('_ttpWantsBand(_intentAnswer, executed, _loadHoldForBand())');
    expect(i).toBeGreaterThan(0);
    const pre = src.slice(i - 300, i);
    expect(pre).toContain('_keylessTtpBandOn()');
    expect(pre).toContain('!(c && c.profile)');
    expect(pre).toContain('!_isCleanPlatform()');
  });
  it('Grok #728: with a band the headline no longer opens "is not measurable from this run"', () => {
    const out = withKeylessTtpBand(q2, 'PJM', isoTtpRow(CMP, 'PJM'));
    expect(out.headline).not.toMatch(/not measurable/);
    expect(out.headline.startsWith('Time to 100 MW of power for Northern Virginia (PJM), coarse range: 48 months or more')).toBe(true);
    // q8 live 2026-12-09 04:41Z: no place named, so the lead names none.
    const q8 = { headline: `Time to power for no geography bound is not measurable from this run. ${TTP_WITHHELD}` };
    const o8 = withKeylessTtpBand(q8, 'SPP', isoTtpRow(CMP, 'SPP'));
    expect(o8.headline.startsWith('Time to power, coarse range: 24 to 48 months (SPP DCPI')).toBe(true);
    expect(o8.headline).not.toMatch(/not measurable|no geography bound/);
    // no band (no row): the answer is untouched, "not measurable" stays
    expect(withKeylessTtpBand(q8, 'SPP', null).headline).toBe(q8.headline);
  });
});
