// reach-answers.mjs: county time to power and grid history reachable through execute_plan (December plan, 2026-12-01).
//
// Both data sets shipped 2026-11-28 (Grok stay-ahead items 8 and 9) and neither was reachable from a plain question:
//   * "Which counties in Virginia have the shortest time to power? Rank by county." routed to market_ranking, read one
//     market's DCPI card (Culpeper) and led "DCPI 23/100"; no county ranking anywhere. "Which Texas counties get power
//     fastest?" matched no class and ran discover_tools alone.
//   * "PJM demand history for the last 30 days" ran get_grid_data with the window and led "no figure in them could be
//     summarised here" (the preview taste found no live demand_mw in a series; fixed in lib/grid-history.mjs).
// This module is the pure part:
//   * countyRankAsk(text): a ranking of counties by time to power ("which counties", "rank by county", "county-level
//     time to power"). One named county ("time to power in Loudoun County") is not a ranking and stays where it was.
//   * countyRankSequence({state, iso}): get_refined_queue for the state (it carries the county time_to_power block,
//     dchub-backend util/county_ttp.py) and the state power timeline beside it, both independent.
//   * buildCountyRankAnswer / buildHistoryAnswer: the intent_answer each class leads with. The county answer leads with
//     the ranked counties (county, months, source, as_of) when served; below full access it says the ranking is
//     withheld; for a state off ERCOT it says plainly that no county figure exists there and why. The history answer
//     leads with a dated series summary, or with the direct call when the step did not answer.
// Never a discover_tools ending: every branch leads with a figure, a withheld sentence or the one call to make.
// PURE: no I/O, never throws (returns null).

import { queueDateWord } from './queue-data-words.mjs';
import { countyTtpEvidence } from './county-ttp.mjs';
import { historySummary, historyDirectCall, HISTORY_RANGE_WITHHELD } from './grid-history.mjs';
import { factsFromStep } from './plan-step-facts.mjs';
import { spokenDay } from './cite-day.mjs';

export const COUNTY_TTP_CLASS = 'county_ttp';
export const COUNTY_TTP_FIELD = 'get_refined_queue.time_to_power.counties[].median_months';
// The only grid with completed-project dates per county (dchub-backend util/county_ttp.py: ERCOTQueue; LBNL's terms
// are unconfirmed, so no other ISO is read).
export const COUNTY_TTP_GRID = 'ERCOT';
export const COUNTY_TTP_STATE = 'TX';

const COUNTY_SET_RE = /\b(?:counties|by\s+county|per\s+county|county[-\s]level|county[-\s]by[-\s]county|which\s+county|each\s+county|every\s+county|rank\w*\s+(?:the\s+)?(?:[a-z]+\s+)?county)\b/i;
// Time to power named outright, or a speed word beside a power word ("fastest" alone could be permitting or fiber).
const TTP_ASK_RE = /\b(?:time[\s-]to[\s-]power|speed[\s-]to[\s-]power|(?:get|gets|getting)\s+(?:grid\s+)?power|power\s+(?:fastest|quickest|soonest|first)|interconnect(?:ion)?\s+(?:time|times|wait|waits|speed)|queue\s+(?:time|times|wait|waits)|energi[sz]ation)\b/i;
const SPEED_RE = /\b(?:fastest|quickest|soonest|shortest|earliest)\b/i;
const DCPI_RE = /\b(?:dcpi|power\s+index)\b/i;
const POWER_WORD_RE = /\b(?:power|grid|interconnect\w*|energi[sz]\w*|electricity)\b/i;

export function countyRankAsk(text) {
  try {
    const t = String(text || '').slice(0, 1000);
    // An ask that names the DCPI ("Rank Texas counties by shortest time to power ... with DCPI") keeps the DCPI state canvas
    // (test/execute-plan-quality-1127.test.mjs Q3): the index ranks markets, and that run reads it.
    if (DCPI_RE.test(t)) return false;
    return COUNTY_SET_RE.test(t) && (TTP_ASK_RE.test(t) || (SPEED_RE.test(t) && POWER_WORD_RE.test(t)));
  } catch (_e) { return false; }
}

const STATE_NAME = Object.freeze({ AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
  IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska',
  NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina',
  ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' });
export const stateName = (st) => STATE_NAME[String(st || '').toUpperCase()] || String(st || '');

// The state a county ranking reads: the one the question named, else Texas when it names ERCOT or no grid at all
// (the only state with county figures; the answer says the scope was chosen), else none (the grid named is read).
export function countyRankScope({ state = null, iso = null, text = '' } = {}) {
  const st = typeof state === 'string' && /^[A-Z]{2}$/.test(state) ? state : null;
  if (st) return { state: st, iso: null, defaulted: false };
  const g = typeof iso === 'string' && iso.trim() ? iso.trim().toUpperCase() : (/\bercot\b/i.test(String(text)) ? 'ERCOT' : null);
  if (!g || g === COUNTY_TTP_GRID) return { state: COUNTY_TTP_STATE, iso: null, defaulted: !g };
  return { state: null, iso: g, defaulted: false };
}

export function countyRankSequence(scope) {
  const s = scope && typeof scope === 'object' ? scope : countyRankScope({});
  const where = s.state ? stateName(s.state) : s.iso;
  const steps = [{ step: 1, tool: 'get_refined_queue', depends_on: [], estimated_calls: 1,
    why: `County time to power for ${where}: the queue read carries the county block (median months completed generation `
      + `projects took from queue entry to grid sync, ${COUNTY_TTP_GRID} counties; other grids get their ISO-wide figure, said so).`,
    args_hint: s.state ? { state: s.state } : { iso: s.iso } }];
  if (s.state) {
    steps.push({ step: 2, tool: 'get_power_availability_timeline', depends_on: [], estimated_calls: 1,
      why: `${where}'s dated power-supply context beside the county figures (state grain).`, args_hint: { state: s.state } });
  }
  return steps;
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = spokenDay;   // the America/Phoenix day, so as_of is the day the line says (5.78, lib/cite-day.mjs)
function parsed(full) {
  if (isObj(full)) return full;
  if (typeof full === 'string') { try { const o = JSON.parse(full); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}
const payloadOf = (e, fullByEntry) => parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result);
const ran = (e) => !!e && (e.status === 'executed' || e.status === 'gated_preview');
const statusWords = (e) => `${e.status || 'not run'}${num(e.ms) != null ? ` after ${Math.round(e.ms).toLocaleString('en-US')} ms` : ''}`;
const oldest = (ds) => ds.filter(Boolean).sort()[0] || null;
const srcLine = (asOf, via = '') => `Source: DC Hub (dchub.cloud)${via}${asOf ? `, as of ${asOf}` : ''}`;

// The counties the returned rows sit in, most rows first (a preview's rows are a slice: said as such).
function rowCounties(rows, st) {
  const by = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isObj(r) || typeof r.county !== 'string' || !r.county.trim()) continue;
    if (st && r.state && String(r.state).toUpperCase() !== st) continue;
    const c = r.county.trim().replace(/\s+county$/i, '');
    by.set(c, (by.get(c) || 0) + 1);
  }
  return [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
}

export function buildCountyRankAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || ctx.intent_class !== COUNTY_TTP_CLASS) return null;
    const ex = Array.isArray(executed) ? executed : [];
    const qe = ex.find((e) => e && e.tool === 'get_refined_queue');
    const scope = countyRankScope({ state: ctx.state, iso: Array.isArray(ctx.constraint_iso) && ctx.constraint_iso.length === 1 ? ctx.constraint_iso[0] : null, text: ctx.intent });
    const st = (qe && qe.args && typeof qe.args.state === 'string' ? qe.args.state.toUpperCase() : null) || scope.state;
    const where = st ? stateName(st) : (scope.iso || 'the grid asked');
    const evidence = [];
    const notEstablished = [];
    const dates = [];
    let headline;
    let counties = null;
    let basis = null;
    if (scope.defaulted) notEstablished.push(`No state was named; ${COUNTY_TTP_STATE} (${COUNTY_TTP_GRID}) was read because it is the only grid with county time-to-power figures.`);
    const p = qe && ran(qe) ? payloadOf(qe, fullByEntry) : null;
    if (!p) {
      const call = `get_refined_queue ${st ? `state=${st}` : `iso=${scope.iso}`}`;
      headline = `County time to power for ${where}: the queue read did not answer in this run (${qe ? statusWords(qe) : 'not run'}); call ${call} directly for the county figures.`;
      notEstablished.push(`No county ranking for ${where} from this run: the queue step did not return.`);
    } else {
      const b = isObj(p.time_to_power) ? p.time_to_power : null;
      const blockWithheld = !b && (p._time_to_power_withheld === true || p._time_to_power_in_pro === true);
      const isos = Object.keys(isObj(p.freshness_by_iso) ? p.freshness_by_iso : {});
      const qAsOf = oldest(Object.values(isObj(p.freshness_by_iso) ? p.freshness_by_iso : {}).map((f) => isObj(f) ? day(f.source_as_of) : null)) || day(p.source_as_of);
      const ercotDay = day(isObj(p.ercotqueue) ? p.ercotqueue.as_of : null) || (b ? day(b.as_of) : null);
      const lines = b ? countyTtpEvidence(p) : [];
      if (b) {
        const rows = (Array.isArray(b.counties) ? b.counties : []).filter((r) => isObj(r) && num(r.median_months) != null && num(r.rank) != null)
          .sort((x, y) => x.rank - y.rank);
        if (b.as_of) dates.push(day(b.as_of));
        if (rows.length) {
          counties = rows.map((r) => ({ rank: r.rank, county: r.county, state: r.state || st || null, median_months: r.median_months,
            p25_months: num(r.p25_months), p75_months: num(r.p75_months), completed_projects: num(r.completed_projects),
            basis: r.basis || 'county_completed', source: b.source || null, as_of: day(b.as_of) }));
          basis = { field: COUNTY_TTP_FIELD, scope: 'county_completed' };
        }
        headline = `County time to power for ${where}: ${lines[0] || `no county has enough completed projects for its own figure (${b.source || 'ERCOTQueue'}${day(b.as_of) ? `, as of ${day(b.as_of)}` : ''}).`}`;
        evidence.push(...lines.slice(1));
        if (!rows.length) notEstablished.push(`The county ranking for ${where} is withheld at this access level (the months and the order).`);
      } else if (blockWithheld) {
        if (ercotDay) dates.push(ercotDay);
        headline = `County time to power for ${where}: DC Hub ranks ${COUNTY_TTP_GRID} counties by the median months completed generation `
          + `projects took from queue entry to grid sync (ERCOTQueue, from ERCOT's Generation Interconnection Status report${ercotDay ? `, as of ${ercotDay}` : ''}); `
          + 'the county ranking, its months and the counties in it are withheld at this access level.';
        notEstablished.push(`No county figure is quoted for ${where}: the county time_to_power block is withheld at this access level.`);
      } else {
        // A state off ERCOT: no completed-project dates are held per county there. Said plainly, with what is held.
        const grid = isos.filter((x) => x !== COUNTY_TTP_GRID).join('/') || scope.iso || 'its grid';
        headline = `No county ranking for ${where}: DC Hub measures county time to power only for ${COUNTY_TTP_GRID} (Texas) counties, `
          + `from completed generation projects' queue-entry-to-grid-sync dates; ${grid} publishes no such dates, so ${where} has no county figure.`;
        const ttps = (Array.isArray(p.results) ? p.results : []).map((r) => num(r && r.estimated_ttp_months)).filter((x) => x != null);
        const ttpHeld = (Array.isArray(p.results) ? p.results : []).some((r) => isObj(r) && r._estimated_ttp_months_withheld === true);
        if (ttps.length) {
          const lo = Math.min(...ttps), hi = Math.max(...ttps);
          headline += ` The ${grid}-wide estimate on its queue rows is ${lo === hi ? lo : `${lo}-${hi}`} months (get_refined_queue.estimated_ttp_months${qAsOf ? `, queue data ${queueDateWord(p)} ${qAsOf}` : ''}), one figure for the whole grid, not by county.`;
        } else if (ttpHeld) {
          headline += ` The ${grid}-wide estimate (get_refined_queue.estimated_ttp_months, one figure for the whole grid) is withheld at this access level.`;
        }
        notEstablished.push(`No county-level time to power exists for ${where}; do not rank its counties by time to power.`);
      }
      if (qAsOf) dates.push(qAsOf);
      const total = num(p.count_total_matching);
      if (total != null && st) evidence.push(`${total.toLocaleString('en-US')} active interconnection-queue projects in ${st}${qAsOf ? ` (queue data ${queueDateWord(p)} ${qAsOf})` : ''}.`);
      const rc = rowCounties(p.results, st);
      if (rc.length && !counties) evidence.push(`Queue projects returned sit in ${rc.map(([c, n]) => `${c} County (${n})`).join(', ')} (the rows shown, not a ranking by time to power).`);
    }
    const tl = ex.find((e) => e && e.tool === 'get_power_availability_timeline' && ran(e));
    const tp = tl ? payloadOf(tl, fullByEntry) : null;
    if (tp) for (const f of factsFromStep('get_power_availability_timeline', tp, tl.args || {}).slice(0, 1)) { evidence.push(f.text); if (f.as_of) dates.push(day(f.as_of)); }
    const asOf = oldest(dates);
    return {
      kind: 'county_ttp', requested_mw: null, geography: st ? `${st} (counties)` : `${where} (counties)`,
      headline, verdict: null, evidence, not_established: notEstablished,
      ...(counties ? { counties } : {}),
      ...(basis ? { time_to_power_basis: basis } : {}),
      as_of: asOf, relay: null,
      source: srcLine(asOf),
    };
  } catch (_e) { return null; }
}

export function buildHistoryAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || ctx.intent_class !== 'grid_history') return null;
    const ex = (Array.isArray(executed) ? executed : []).filter((e) => e && e.tool === 'get_grid_data');
    if (!ex.length) return null;
    const lines = [];
    const evidence = [];
    const notEstablished = [];
    const dates = [];
    let preview = false;
    for (const e of ex) {
      const a = e.args || {};
      const iso = String(a.iso || 'the grid').toUpperCase();
      const p = ran(e) ? payloadOf(e, fullByEntry) : null;
      const s = p ? historySummary(p) : null;
      if (s) {
        lines.push(s);
        if (day(p.as_of)) dates.push(day(p.as_of));
        const capped = !Array.isArray(p.rows) || p.rows_capped === true || isObj(p.taste);
        if (capped) preview = true;
        if (p.series_id) evidence.push(`${iso} EIA series: ${p.series_id}${p.day_boundary ? ` (${p.day_boundary})` : ''}.`);
        if (capped) notEstablished.push(`The min-max range for ${iso} over ${p.start} to ${p.end} is not established here: ${HISTORY_RANGE_WITHHELD}.`);
        continue;
      }
      const err = p && (p.detail || p.error);
      lines.push(err
        ? `${iso} history: ${String(err).replace(/\.?\s*$/, '.')}`
        : `${iso} history did not answer inside the plan (${statusWords(e)}); call ${historyDirectCall(a)} directly for the series.`);
      notEstablished.push(`No ${iso} series from this run.`);
    }
    const asOf = oldest(dates);
    if (preview) evidence.push('Withheld at this access level: every row but the newest, and so the min-max range; full access returns every row.');
    return {
      kind: 'grid_history', requested_mw: null,
      geography: [...new Set(ex.map((e) => String((e.args && e.args.iso) || '').toUpperCase()).filter(Boolean))].join('/') + ' (grid)',
      headline: lines.join(' '), verdict: null, evidence, not_established: notEstablished,
      as_of: asOf, relay: null,
      source: srcLine(asOf, ' from U.S. EIA-930'),
    };
  } catch (_e) { return null; }
}
