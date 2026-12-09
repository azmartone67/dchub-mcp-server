// keyless-ttp-band.mjs: a coarse time-to-power range on a keyless execute_plan answer (owner 2026-12-08, MCP health
// benchmark item 1: "Yes, show a band").
//
// A keyless "time to power for 100 MW in Northern Virginia" said only "Time to power is withheld at this access level",
// while other keyless servers give a figure. The owner's 2026-11-16 decision (lib/iso-bands.mjs, Note K item 7A) already
// gives a free compare_isos answer a coarse band of the SAME exact value; this carries that band into the plan answer:
//   * the ISO the plan ran on (exactly one RTO), its DCPI average time to power (avg_time_to_power_months, read from the
//     server view by the caller), cut by timeToPowerBand: under 24 / 24 to 48 / 48 or more months;
//   * the exact months, sub-scores and rows stay withheld (the sentence says so);
//   * never for a held ISO or a plan touching a held state (keyless DCPI hold, lib/dcpi-hold-links.mjs): the hold
//     treats the time-to-power band as part of what it holds;
//   * nothing changes when the answer does not say the figure is withheld, or when no value is read: no guessed band.
// DCHUB_KEYLESS_TTP_BAND=0 turns it off. Pure: no I/O, never throws.
import { timeToPowerBand } from './iso-bands.mjs';
import { TTP_WITHHELD } from './intent-answers.mjs';

export const KEYLESS_TTP_RTOS = new Set(['PJM', 'ERCOT', 'MISO', 'CAISO', 'SPP', 'NYISO', 'ISONE']);
const SAID = { '<24 mo': 'under 24 months', '24-48 mo': '24 to 48 months', '48+ mo': '48 months or more' };
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').replace(/^ISONE$|^ISNE$/, 'ISONE');
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

export function keylessTtpBandOn(env = process.env) { return env.DCHUB_KEYLESS_TTP_BAND !== '0'; }

/** The one RTO a plan's steps ran on, or null (none, several, or not an RTO). */
export function planIso(executed) {
  const seen = new Set();
  for (const e of Array.isArray(executed) ? executed : []) {
    const a = e && e.args;
    if (a && typeof a.iso === 'string' && a.iso) seen.add(norm(a.iso));
  }
  if (seen.size !== 1) return null;
  const iso = [...seen][0];
  return KEYLESS_TTP_RTOS.has(iso) ? iso : null;
}

/** A state any step was bound to (the hold covers held states). */
function planStates(executed) {
  const out = new Set();
  for (const e of Array.isArray(executed) ? executed : []) {
    const s = e && e.args && e.args.state;
    if (typeof s === 'string' && /^[A-Za-z]{2}$/.test(s)) out.add(s.toUpperCase());
  }
  return out;
}

/** Whether this answer should get a band: the headline says time to power is withheld, one RTO, nothing held. */
export function wantsBand(answer, executed, hold) {
  try {
    if (!answer || typeof answer.headline !== 'string' || !answer.headline.includes(TTP_WITHHELD)) return null;
    const iso = planIso(executed);
    if (!iso) return null;
    const h = hold || { held_isos: [], held_states: [] };
    if ((h.held_isos || []).map(norm).includes(iso)) return null;
    const held = new Set((h.held_states || []).map((s) => String(s).toUpperCase()));
    for (const s of planStates(executed)) if (held.has(s)) return null;
    return iso;
  } catch (_e) { return null; }
}

/** The ISO's DCPI row from /api/v1/dcpi/iso-comparison (server view): { months, as_of } or null. */
export function isoTtpRow(cmp, iso) {
  try {
    const rows = cmp && Array.isArray(cmp.isos) ? cmp.isos : [];
    const r = rows.find((x) => x && norm(x.iso) === iso);
    const m = r && typeof r.avg_time_to_power_months === 'number' && Number.isFinite(r.avg_time_to_power_months) ? r.avg_time_to_power_months : null;
    if (m == null) return null;
    return { months: m, as_of: day(r.as_of) || day(r.computed_at) || day(cmp.as_of) || day(cmp.generated_at) };
  } catch (_e) { return null; }
}

/** The answer with the coarse range in place of the withheld sentence; the same object when anything is missing. */
export function withKeylessTtpBand(answer, iso, row) {
  try {
    if (!answer || !iso || !row) return answer;
    const band = timeToPowerBand(row.months);
    if (!band) return answer;
    const sentence = `Time to power, coarse range: ${SAID[band]} (${iso} DCPI average time to power, ISO-wide${row.as_of ? `, as of ${row.as_of}` : ''}); `
      + 'the exact months, sub-scores and rows are withheld at this access level.';
    let headline = answer.headline.replace(TTP_WITHHELD, sentence);
    if (headline === answer.headline) return answer;
    // Grok #728 recheck (2026-12-08): the headline still opened "<lead> is not measurable from this run." right before
    // the coarse range it then gave. With a band the lead says the range: "<lead>, coarse range: ...". A lead with no
    // place ("for no geography bound") names none, since the range is one ISO's.
    headline = headline.replace(/^([^.]*?) is not measurable from this run\. Time to power, coarse range:/,
      (_m, lead) => `${lead.replace(/ for no geography bound$/, '')}, coarse range:`);
    const notEst = Array.isArray(answer.not_established) ? answer.not_established.map((x) => (typeof x === 'string'
      ? x.replace(/: time-to-power and queue wait are withheld at this access level \(the timing steps ran as previews\)\./,
        `: only the ${iso}-wide coarse range is shown at this access level; the exact months and queue wait are withheld.`)
      : x)) : answer.not_established;
    return { ...answer, headline, not_established: notEst,
      time_to_power_band: { iso, band, said: SAID[band], scope: 'iso', basis: 'avg_time_to_power_months (DCPI ISO average)', as_of: row.as_of || null } };
  } catch (_e) { return answer; }
}
