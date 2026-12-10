// lib/ttp-coarse-lead.mjs — a coarse time-to-power band in the lead when the months are withheld (Grok QA 2026-12-10).
//
// WHY. Keyless execute_plan "Where can I get 100 MW of power in Ohio within 24 months?" (live 2026-12-10) led with
// "Direction: DCPI AVOID in Columbus ..." and no time to power at all, while the plan's own get_market_dcpi_rank step had
// returned time_to_power_band "over_48_months" (an open field; the months are withheld below a paid plan) and the fact
// header beside it said "Time to power over 48 months". The question asked "within 24 months"; the lead never answered.
//
// WHAT (behind DCHUB_TTP_COARSE_LEAD, default OFF; on only for 1 / true / yes / on): when the lead's market verdict comes
// from a DCPI read whose time_to_power_months did NOT come back, and that same read returned a band, the lead gains one
// sentence: "<Market>: DCPI time to power over 48 months (a band; the month figure is not in this read)." The verdict is
// named in it only when the lead does not already say one. ONLY RETURNED FIELDS: no band, no sentence; a lead that
// already speaks of time to power is left alone. A held market (DCPI hold #117162, lib/dcpi-hold-verdicts.mjs) never
// gains one: the caller passes heldOf, and the sentence is worded so the keyless held-verdict scrub (its SCORE pattern
// "time to power over 48 months") would drop it anyway. Pure; never throws.
import { ttpText } from './market-one-reading.mjs';

export const TTP_COARSE_LEAD_FLAG = 'DCHUB_TTP_COARSE_LEAD';
export function ttpCoarseLeadOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[TTP_COARSE_LEAD_FLAG]) || '').trim());
}

const VERDICT_WORD = /\b(?:BUILD|CAUTION|AVOID)\b/;
const TTP_SAID = /\btime[- ]to[- ]power\b/i;
const cap = (s) => String(s).replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * The headline with the coarse band sentence, or the headline unchanged.
 * reads: lib/intent-answers.mjs dcpiReads rows ({ slug, verdict, time_to_power_months, time_to_power_band }).
 * verdict: the answer's verdict object; only a market-scope verdict read from one of `reads` qualifies.
 */
export function withCoarseTtpLead(headline, { verdict, reads, heldOf = () => false, env = process.env } = {}) {
  try {
    if (!ttpCoarseLeadOn(env)) return headline;
    if (typeof headline !== 'string' || !headline.trim() || TTP_SAID.test(headline)) return headline;
    if (!verdict || verdict.scope !== 'market' || !Array.isArray(reads)) return headline;
    const subject = String(verdict.subject || '').toLowerCase();
    const r = reads.find((x) => x && String(x.slug || '').toLowerCase() === subject);
    if (!r || r.time_to_power_months != null || !r.time_to_power_band) return headline;
    if (heldOf(r.slug) || (r.requested && heldOf(r.requested))) return headline;
    const band = ttpText(null, r.time_to_power_band);
    if (!band) return headline;
    const name = cap(String(r.slug).replace(/-/g, ' '));
    const said = (VERDICT_WORD.test(headline) || !VERDICT_WORD.test(String(r.verdict || ''))) ? `DCPI ${band}` : `DCPI ${r.verdict}, ${band}`;
    return `${headline.replace(/\s+$/, '')} ${name}: ${said} (a band; the month figure is not in this read).`;
  } catch (_) { return headline; }
}
