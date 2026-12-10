// ttp-coarse-lead-1210.test.mjs — Grok QA 2026-12-10: keyless "Where can I get 100 MW of power in Ohio within 24 months?"
// led with Columbus' DCPI verdict and no time to power, while its get_market_dcpi_rank step returned
// time_to_power_band over_48_months (months withheld). Behind DCHUB_TTP_COARSE_LEAD (default OFF) the lead says the band.
import { describe, it, expect, afterEach } from 'vitest';
import { buildIntentAnswer } from '../lib/intent-answers.mjs';
import { withCoarseTtpLead, ttpCoarseLeadOn, TTP_COARSE_LEAD_FLAG } from '../lib/ttp-coarse-lead.mjs';
import { withKeylessHeldVerdicts } from '../lib/dcpi-hold-verdicts.mjs';

const Q = 'Where can I get 100 MW of power in Ohio within 24 months?';
const ex = (step, tool, args, result) => ({ step, tool, args, status: 'executed', depth: 'preview', result });
// The live Ohio dcpi step, keyless, 2026-12-10: verdict and band open, the months withheld (null).
const card = (slug, extra = {}) => ex(3, 'get_market_dcpi_rank', { market_slug: slug }, { market_slug: slug, verdict: 'AVOID',
  composite_score: 17.7, time_to_power_band: 'over_48_months', time_to_power_months: null, as_of: '2026-12-10', ...extra });
const ohio = (steps, c = {}) => buildIntentAnswer({ intent: Q, intent_class: 'capacity_search', requested_mw: 100,
  constraint_iso: ['PJM'], states: ['OH'], state_anchor: 'columbus', ...c }, steps).headline;
const SAID = 'Columbus: DCPI time to power over 48 months (a band; the month figure is not in this read).';
afterEach(() => { delete process.env[TTP_COARSE_LEAD_FLAG]; delete process.env.DCHUB_DCPI_HOLD_KEYLESS; });

describe('coarse time-to-power lead (Ohio, live shape)', () => {
  it('flag ON: the lead gives the verdict and the returned band', () => {
    process.env[TTP_COARSE_LEAD_FLAG] = '1';
    const h = ohio([card('columbus')]);
    expect(h).toContain('DCPI AVOID in Columbus');
    expect(h).toContain(SAID);
  });
  it('flag OFF (default): the lead is as before', () => {
    expect(ttpCoarseLeadOn({})).toBe(false);
    expect(ohio([card('columbus')])).not.toMatch(/time to power/i);
  });
  it('only returned fields: no band, no sentence; months served, no band sentence', () => {
    process.env[TTP_COARSE_LEAD_FLAG] = '1';
    expect(ohio([card('columbus', { time_to_power_band: null })])).not.toMatch(/time to power/i);
    expect(ohio([card('columbus', { time_to_power_months: 60.4 })])).not.toContain('a band; the month figure');
  });
  it('a held market never gains a verdict or band (keyless, DCPI hold on)', () => {
    process.env[TTP_COARSE_LEAD_FLAG] = '1';
    process.env.DCHUB_DCPI_HOLD_KEYLESS = '1';
    const steps = [card('phoenix', { verdict: 'CAUTION' })];
    const h = buildIntentAnswer({ intent: 'Where can I get 100 MW of power in Phoenix within 24 months?', intent_class: 'capacity_search',
      requested_mw: 100, constraint_iso: ['WECC'], named_markets: ['phoenix'], keyless: true }, steps).headline;
    expect(h).not.toContain('over 48 months');
    // And the band sentence alone, were it ever written for a held market, is a sentence the keyless scrub drops.
    const scrubbed = withKeylessHeldVerdicts({ content: [{ type: 'text', text: 'Lead. Phoenix: DCPI time to power over 48 months (a band; the month figure is not in this read).' }] }, { keyless: true });
    expect(JSON.stringify(scrubbed)).not.toContain('over 48 months');
  });
  it('the verdict is named in the sentence only when the lead has none', () => {
    const env = { [TTP_COARSE_LEAD_FLAG]: '1' };
    const reads = [{ slug: 'columbus', verdict: 'AVOID', time_to_power_months: null, time_to_power_band: 'over_48_months' }];
    const verdict = { value: 'AVOID', scope: 'market', subject: 'columbus' };
    expect(withCoarseTtpLead('Siting read for 100 MW.', { verdict, reads, env }))
      .toBe('Siting read for 100 MW. Columbus: DCPI AVOID, time to power over 48 months (a band; the month figure is not in this read).');
    expect(withCoarseTtpLead('', { verdict, reads, env })).toBe('');
    expect(withCoarseTtpLead('Time to power is withheld at this access level.', { verdict, reads, env })).toBe('Time to power is withheld at this access level.');
    // A read with no verdict word never prints "DCPI undefined" (owner-merge review 2026-12-10).
    const noVerdict = [{ slug: 'columbus', time_to_power_months: null, time_to_power_band: 'over_48_months' }];
    expect(withCoarseTtpLead('Siting read for 100 MW.', { verdict, reads: noVerdict, env }))
      .toBe('Siting read for 100 MW. Columbus: DCPI time to power over 48 months (a band; the month figure is not in this read).');
  });
});
