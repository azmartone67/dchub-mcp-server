// national-fastest-power.mjs: "Which US markets have the fastest time to power for a 50 MW data center?" answers with
// markets (Grok -> Brain 2026-12-11, tool-call drop item 3).
//
// WHY. Live 2026-12-12, keyless: that question came back as one ISO-wide SPP average, no market named, no evidence.
// lib/plan-quality-1127.mjs read "which markets" as a ranking and "which US markets" as a grid question.
//
// WHAT. The national ask (a speed-of-power ranking with no grid, state, market or point named) leads with the top
// markets of the Data Center Power Index (DCPI) ranking this plan ran, each with its verdict, its open time-to-power
// band and a date. The order is the DCPI ranking's, and the headline says so: the band is not what ranks them. A field
// this caller's own steps did not return is left out, never filled in; modeled months and sub-scores are never read.
// A ranking that returned no rows is said to be unavailable in one line; no grid average stands in for it.
// Pure: no ctx, no network. Kill switch DCHUB_NATIONAL_FASTEST_POWER=0 (routing, lead and bands back to 5.96).

import { spokenDay } from './cite-day.mjs';
import { TTP_BAND_TEXT } from './market-one-reading.mjs';

export const NATIONAL_FASTEST_FLAG = 'DCHUB_NATIONAL_FASTEST_POWER';
export const NAMED_MARKETS = 3;
export const RANKING_UNAVAILABLE = 'The national market ranking by Data Center Power Index (DCPI) is unavailable right now, so no market is named here. A single grid\'s average is not a market ranking; ask again shortly.';
const VERDICTS = new Set(['BUILD', 'CAUTION', 'AVOID']);

export function nationalFastestOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env[NATIONAL_FASTEST_FLAG]) || '').trim());
}

/** The plan's signals name a speed-of-power ranking and no place at all. */
export function nationalFastestAsk(sig, env = process.env) {
  return !!(nationalFastestOn(env) && sig && sig.__fastestPower && !sig.iso && !sig.state && !sig.stateFromPlace && !sig.market
    && !sig.coords && !sig.placeScope && !sig.__usRegion && !(Array.isArray(sig.isos) && sig.isos.length)
    && !(Array.isArray(sig.states) && sig.states.length));
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function payload(v) {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const p = JSON.parse(v); return isObj(p) ? p : null; } catch (_e) { return null; } }
  return null;
}
const ran = (e) => !!e && (e.status === 'executed' || e.status === 'gated_preview');

/** The open band of a DCPI card, as words, or null. Never derived from months. */
export function bandWords(card) {
  const b = card && card.time_to_power_band;
  return typeof b === 'string' && Object.hasOwn(TTP_BAND_TEXT, b) ? TTP_BAND_TEXT[b] : null;
}

/**
 * The intent_answer of a national fastest-power plan, or null when the plan ran no market ranking.
 * payloadOf(entry) is the step's payload as THIS caller received it.
 */
export function buildNationalFastestAnswer(executed, payloadOf) {
  try {
    const steps = Array.isArray(executed) ? executed : [];
    const read = (e) => payload(payloadOf ? payloadOf(e) : e.result);
    const rank = steps.find((e) => e && e.tool === 'rank_markets');
    if (!rank) return null;
    const p = ran(rank) ? read(rank) : null;
    const rows = p && Array.isArray(p.results) ? p.results.filter((r) => isObj(r) && (r.city || r.market || r.name || r.slug)) : [];
    if (!rows.length) return { kind: 'fastest_power_markets', status: 'unavailable', headline: RANKING_UNAVAILABLE, markets: [] };

    const cards = new Map();
    for (const e of steps) {
      if (!ran(e) || e.tool !== 'get_market_dcpi_rank') continue;
      const c = read(e);
      const slug = (e.args && (e.args.market_slug || e.args.market)) || (c && (c.market_slug || c.slug));
      if (c && slug) cards.set(String(slug), c);
    }
    const markets = rows.slice(0, NAMED_MARKETS).map((r) => {
      const slug = r.slug || r.metro_slug || r.market_slug || null;   // live rows carry metro_slug, as in ranked-table-lead.mjs
      const card = slug ? cards.get(String(slug)) : null;
      const city = r.city || r.market || r.name || slug;
      const verdict = [card && card.verdict, r.dcpi_verdict, r.verdict].map((v) => String(v || '').toUpperCase()).find((v) => VERDICTS.has(v));
      const band = bandWords(card);
      const asOf = spokenDay(r.as_of) || spokenDay(r.computed_at) || spokenDay(card && card.as_of) || spokenDay(card && card.computed_at) || null;
      return { market: r.state && !String(city).endsWith(`, ${r.state}`) ? `${city}, ${r.state}` : String(city), ...(slug ? { slug } : {}),
        ...(verdict ? { dcpi_verdict: verdict } : {}), ...(band ? { time_to_power_band: card.time_to_power_band } : {}), ...(asOf ? { as_of: asOf } : {}) };
    });
    const asOf = markets.map((m) => m.as_of).filter(Boolean).sort()[0] || null;
    const say = (m) => {
      const bits = [m.dcpi_verdict, m.time_to_power_band && `time to power ${TTP_BAND_TEXT[m.time_to_power_band]}`].filter(Boolean);
      return m.market + (bits.length ? ` (${bits.join(', ')})` : '');
    };
    return { kind: 'fastest_power_markets',
      headline: `Top US markets to get power, in Data Center Power Index (DCPI) order${asOf ? `, as of ${asOf}` : ''}: ${markets.map(say).join('; ')}.`,
      markets, ranked_by: 'Data Center Power Index (DCPI)', ...(asOf ? { as_of: asOf } : {}) };
  } catch (_e) { return null; }
}
