// grid-history.mjs: history wording for get_grid_data (Grok stay-ahead pack 2026-11-28, item 9).
//
// get_grid_data answered only the live reading and the last 24 h. It now takes start, end, resample (hour/day/month)
// and agg, read from EIA-930 history by the backend (/api/v1/grid/history/<region>, dchub-backend
// routes/grid_history.py). This module is the pure part:
//   * gridHistoryAsk(text): does the question ask for a series over time ("trend", "since", "by month", "over the
//     last two years", "monthly")? "right now" / "today" / "current" never does.
//   * gridHistoryArgs(text, now): the start/end/resample/agg/metric that wording asks for.
//   * capHistoryRows(payload, full): below full access the newest PREVIEW_ROWS rows, and one plain sentence that
//     names no plan (owner rule; LINE_BANNED in lib/preview-scope.mjs is checked on it in the tests).
// PURE: no I/O, never throws.

export const PREVIEW_ROWS = 6;
export const HISTORY_RESAMPLES = Object.freeze(['hour', 'day', 'month']);
export const HISTORY_AGGS = Object.freeze(['max', 'mean', 'min', 'sum']);

const NOW_RE = /\b(right\s+now|now|today|current(ly)?|live|latest|at\s+the\s+moment|this\s+hour)\b/i;
const SERIES_RE = new RegExp([
  '\\btrends?\\b', '\\btrending\\b', '\\bsince\\s+(?:\\d{4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|last|the)',
  '\\bby\\s+(?:month|day|hour|year|week)\\b', '\\b(?:monthly|daily|hourly)\\b', '\\bper\\s+(?:month|day|hour)\\b',
  '\\bover\\s+the\\s+(?:last|past)\\b', '\\b(?:last|past)\\s+(?:\\d+|one|two|three|four|five|six|twelve|several)\\s+(?:years?|months?|weeks?|days?)\\b',
  '\\b(?:last|past)\\s+(?:year|month|week)\\b', '\\bhistor(?:y|ical)\\b', '\\btime\\s+series\\b', '\\bfrom\\s+\\d{4}\\b',
  // December plan (reach, 2026-12-01): an explicit date range ("2026-10-01 to 2026-11-30", "between ... and ...").
  '\\b\\d{4}-\\d{2}-\\d{2}\\s*(?:to|through|thru|until|and|-|\\u2013)\\s*\\d{4}-\\d{2}-\\d{2}\\b',
].join('|'), 'i');
// "2026-10-01 to 2026-11-30" / "between 2026-10-01 and 2026-11-30": the explicit window, in either order.
const RANGE_RE = /\b(\d{4}-\d{2}-\d{2})\s*(?:to|through|thru|until|and|-|\u2013)\s*(\d{4}-\d{2}-\d{2})\b/i;
// A grid metric must be named: a series of what.
const METRIC_RE = /\b(demand|load|peak|generation|fuel\s+mix|generation\s+mix|mix|gas|wind|solar|nuclear|coal|megawatts?|mw)\b/i;
const MIX_RE = /\b(fuel\s+mix|generation\s+mix|mix|generation|gas|wind|solar|nuclear|coal|renewables?)\b/i;
const DEMAND_RE = /\b(demand|load|peak)\b/i;
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, twelve: 12, several: 3 };
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const iso = (d) => d.toISOString().slice(0, 10);
// The backend's span limits in days (dchub-backend routes/grid_history.py MAX_SPAN_DAYS): a window past them is a
// 400 span_too_long, so the words' window is clamped to them here and the step says so.
export function historySpanLimit(metric, resample, agg) {
  if (metric === 'fuel_mix') return resample === 'hour' ? 14 : 1825;
  if (resample === 'hour') return 31;
  return agg === 'sum' ? 3650 : 1460;
}
const daysBefore = (now, n) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - n));

export function gridHistoryAsk(text) {
  try {
    const t = String(text || '');
    if (!SERIES_RE.test(t) || !METRIC_RE.test(t)) return false;
    // "right now" with no series word beside it is the live reading; "since last year ... now" still asks a series.
    if (NOW_RE.test(t) && !/\b(since|trend|by\s+(month|day|hour)|monthly|daily|over\s+the|last\s+\w+\s+(years?|months?))\b/i.test(t)) return false;
    return true;
  } catch (_e) { return false; }
}

// The window the words name, the bucket they ask for and what to take in each bucket.
export function gridHistoryArgs(text, now = new Date()) {
  try {
    const t = String(text || '');
    if (!gridHistoryAsk(t)) return null;
    const metric = DEMAND_RE.test(t) && !/\b(fuel|generation)\s+mix\b/i.test(t) ? 'demand' : (MIX_RE.test(t) ? 'fuel_mix' : 'demand');
    let resample = /\b(by\s+hour|hourly|per\s+hour)\b/i.test(t) ? 'hour'
      : /\b(by\s+day|daily|per\s+day)\b/i.test(t) ? 'day'
        : /\b(by\s+month|monthly|per\s+month|by\s+year|yearly|annual)\b/i.test(t) ? 'month' : null;
    // Window: "last N years/months/weeks/days", "since <year>" / "since <month> <year>", else by resample.
    let days = null;
    let start = null;
    let endDay = null;
    const rg = t.match(RANGE_RE);
    if (rg && !Number.isNaN(Date.parse(`${rg[1]}T00:00:00Z`)) && !Number.isNaN(Date.parse(`${rg[2]}T00:00:00Z`))) {
      const [a, b] = rg[1] <= rg[2] ? [rg[1], rg[2]] : [rg[2], rg[1]];
      start = a;
      endDay = b > iso(now) ? iso(now) : b;
      days = Math.round((Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
    }
    const m = rg ? null : t.match(/\b(?:last|past)\s+(\d+|one|two|three|four|five|six|twelve|several)?\s*(years?|months?|weeks?|days?)\b/i);
    if (m) {
      const n = m[1] ? (WORDS[m[1].toLowerCase()] || parseInt(m[1], 10)) : 1;
      const unit = m[2].toLowerCase().replace(/s$/, '');
      days = n * (unit === 'year' ? 365 : unit === 'month' ? 30 : unit === 'week' ? 7 : 1);
    }
    const s = rg ? null : t.match(/\bsince\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(\d{4})\b/i)
      || t.match(/\bfrom\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(\d{4})\b/i);
    if (s) start = `${s[2]}-${String(s[1] ? MONTHS[s[1].toLowerCase().slice(0, 3)] : 1).padStart(2, '0')}-01`;
    if (!resample) resample = (days != null && days <= 7) ? 'hour' : (days != null && days <= 92) ? 'day' : 'month';
    if (!start) {
      const d = days != null ? days : (resample === 'hour' ? 2 : resample === 'day' ? 30 : 365);
      // "last two years by month" = 24 whole months: start on the first of the month, 24 months back.
      if (resample === 'month' && d >= 28) {
        const back = Math.round(d / 30.4375);
        start = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back + 1, 1)));
      } else {
        start = iso(daysBefore(now, Math.max(0, d - 1)));
      }
    }
    const peak = /\b(peak|max(imum)?|highest|record)\b/i.test(t);
    const low = /\b(min(imum)?|lowest|trough)\b/i.test(t);
    const total = /\b(total|sum|mwh|energy)\b/i.test(t);
    const agg = metric === 'fuel_mix' ? (resample === 'hour' ? 'mean' : 'sum')
      : peak ? 'max' : low ? 'min' : total ? 'sum' : 'mean';
    const end = endDay || iso(now);
    const lim = historySpanLimit(metric, resample, agg);
    const today = endDay ? Date.parse(`${endDay}T00:00:00Z`) : Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const span = Math.round((today - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
    if (span > lim) {
      const asked = start;
      const c = new Date(today - (lim - 1) * 86400000);
      // whole months stay whole: a clamped monthly window starts on the next first of the month
      start = resample === 'month' && c.getUTCDate() !== 1
        ? iso(new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth() + 1, 1))) : iso(c);
      return { metric, start, end, resample, agg, clamped_from: asked, max_span_days: lim };
    }
    return { metric, start, end, resample, agg };
  } catch (_e) { return null; }
}

// Below full access: the newest PREVIEW_ROWS rows and a plain sentence. The backend serves every row to this server
// (X-Internal-Key), so the cap for an MCP caller is applied here.
export function capHistoryRows(payload, full) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.rows)) return payload;
  if (full || payload.rows.length <= PREVIEW_ROWS) return payload;
  const total = payload.rows.length;
  return {
    ...payload,
    rows: payload.rows.slice(-PREVIEW_ROWS),
    rows_returned: PREVIEW_ROWS,
    rows_total: typeof payload.rows_total === 'number' ? payload.rows_total : total,
    rows_capped: true,
    cap_note: `${total} rows in the window; the newest ${PREVIEW_ROWS} are shown at this access level. Full access returns every row.`,
  };
}

// One dated line for a plan answer: what the series is, how many rows, the newest period and its value.
export function historyLine(p) {
  try {
    if (!p || p._entity !== 'grid_history' || !Array.isArray(p.rows) || !p.rows.length) return null;
    const last = p.rows[p.rows.length - 1];
    const what = p.metric === 'demand'
      ? `${p.agg === 'max' ? 'peak' : p.agg === 'min' ? 'lowest' : p.agg === 'sum' ? 'total' : 'average'} demand`
      : 'generation mix';
    const v = p.metric === 'demand' && typeof last.value === 'number'
      ? `${last.value.toLocaleString('en-US')} ${p.agg === 'sum' ? 'MWh' : 'MW'}` : null;
    const n = p.rows.length;
    const shown = p.rows_capped ? `${n} of ${p.rows_total} rows shown` : `${n} row${n === 1 ? '' : 's'}`;
    return `${p.region || p.respondent} ${what} by ${p.resample}, ${p.start} to ${p.end}: ${shown}`
      + `${v ? `; ${last.period}: ${v}` : ''} (EIA-930${p.as_of ? `, as of ${String(p.as_of).slice(0, 10)}` : ''}).`;
  } catch (_e) { return null; }
}

// The plan for a history ask: one get_grid_data step per grid named (at most three), each with the window the words
// asked for. `grids` is [{grid, state?}] (lib/plan-entities.mjs mixGrids). No grid named: no steps (the caller keeps
// the plan it had).
export function gridHistorySequence(grids, text, now = new Date()) {
  const args = gridHistoryArgs(text, now);
  if (!args || !Array.isArray(grids) || !grids.length) return [];
  return grids.slice(0, 3).map((g, i) => ({
    step: i + 1, tool: 'get_grid_data', depends_on: [], estimated_calls: 1,
    why: `EIA-930 history for ${g.grid}${g.state ? ` (the grid serving ${g.state})` : ''}: ${args.metric === 'demand' ? 'demand' : 'generation mix'}`
      + ` by ${args.resample} (${args.agg}) from ${args.start} to ${args.end}, each row set with its EIA series id and as_of.`
      + (args.clamped_from ? ` The words asked from ${args.clamped_from}; one read covers at most ${args.max_span_days} days, so it starts at ${args.start}.` : ''),
    args_hint: { iso: g.grid === 'ISONE' ? 'ISO-NE' : g.grid, metric: args.metric, start: args.start, end: args.end,
      resample: args.resample, agg: args.agg },
  }));
}

// ---- December plan (reach, 2026-12-01): a history ask LEADS with a dated series summary -------------------------
// Live 2026-12-01, "PJM demand history for the last 30 days": the plan routed to get_grid_data with the window, but
// the preview taste (lib/free-decision-taste.mjs _gridDataTaste) looked for a live demand_mw, found none in the series
// payload, published "headline unmeasured" and withheld every row, so the lead read "no figure in them could be
// summarised here". A series preview now publishes ONE headline, the newest row at its period (the series' analog of
// the live reading's demand at its hour, owner 2026-11-23: one headline, the rest withheld with counts), plus the
// window, the bucket, the row count, the EIA series id, source and as_of. Every older row, and so the min-max range,
// stays withheld and is named.

// Inside a plan a get_grid_data step answers within this ceiling or reads timed_out (with the direct call named).
// The backend's preview read is at most two EIA pages; measured live 2026-12-01 at 4.9 s for 30 daily rows.
export const HISTORY_STEP_CEILING_MS = 10000;
export const HISTORY_RANGE_WITHHELD = 'the older rows and the min-max range over the window are withheld at this access level';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const numv = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmtv = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('en-US');
const day10 = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const unitOf = (p) => (p.metric === 'demand' ? (p.agg === 'sum' || /^MWh/.test(String(p.units || '')) ? 'MWh' : 'MW') : '%');
function whatOf(p) {
  if (p.metric !== 'demand') return 'generation mix';
  // EIA's daily rows are summed whatever agg was asked (dchub-backend routes/grid_history.py _shape): units "MWh".
  if (p.agg === 'sum' || /^MWh/.test(String(p.units || ''))) return 'total demand';
  return `${p.agg === 'max' ? 'peak' : p.agg === 'min' ? 'lowest' : 'average'} demand`;
}
// The top three fuels of one mix row by share: "natural gas 41.2%, nuclear 30.1%, coal 12%".
function mixShares(row, names) {
  const sp = isObj(row && row.share_pct) ? row.share_pct : null;
  if (!sp) return null;
  const top = Object.entries(sp).filter(([, v]) => numv(v) != null).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (!top.length) return null;
  const nm = (f) => String((isObj(names) && isObj(names[f]) && names[f].name) || f).toLowerCase();
  return top.map(([f, v]) => `${nm(f)} ${v}%`).join(', ');
}

// The taste of a series payload below full access: { kept, taste, withheld, fields }, or null when `p` is not one.
export function historyTasteParts(p) {
  try {
    if (!isObj(p) || p._entity !== 'grid_history' || !Array.isArray(p.rows) || !p.rows.length) return null;
    const last = p.rows[p.rows.length - 1];
    const total = numv(p.rows_total) != null ? p.rows_total : p.rows.length;
    const demand = p.metric === 'demand';
    const v = demand ? numv(last && last.value) : null;
    const headline = demand
      ? { name: 'newest_row_value', value: v, unit: unitOf(p), window: last && last.period ? String(last.period) : null,
        as_of: p.as_of || null, basis: `EIA-930 ${whatOf(p)} for the newest ${p.resample} in the window (${p.start} to ${p.end})` }
      : { name: 'newest_row_mix', value: mixShares(last, p.fuels), unit: 'share of generation',
        window: last && last.period ? String(last.period) : null, as_of: p.as_of || null,
        basis: `EIA-930 generation by fuel for the newest ${p.resample} in the window (${p.start} to ${p.end})` };
    const kept = { _entity: 'grid_history' };
    for (const k of ['region', 'respondent', 'metric', 'resample', 'agg', 'start', 'end', 'units', 'day_boundary', 'series_id',
      'legacy_series_id', 'as_of', 'fetched_at', 'source']) if (p[k] !== undefined && p[k] !== null) kept[k] = p[k];
    kept.rows_total = total;
    kept.rows_shown = 0;
    const older = Math.max(0, total - 1);
    const withheld = older ? [{ section: 'older_rows', count: older }, { section: 'min_max_range', count: 2 }] : [];
    const taste = { headline, source: p.source || 'U.S. EIA, Hourly Electric Grid Monitor (EIA-930)',
      cite_as: `DC Hub (dchub.cloud) from U.S. EIA-930${p.as_of ? `, as of ${p.as_of}` : ''}` };
    return { kept, taste, withheld, fields: older ? ['rows'] : [] };
  } catch (_e) { return null; }
}

// One dated summary sentence of a series step, full rows or taste. null when the payload is not a series.
//   full:    "PJM average demand by day, 2026-11-02 to 2026-12-01 (30 rows): newest 2026-11-30 95,210 MW; range
//             81,002 MW (2026-11-09) to 104,880 MW (2026-11-27) (EIA-930, as of 2026-11-30)."
//   preview: "... (30 rows): newest 2026-11-30 95,210 MW; the older rows and the min-max range over the window are
//             withheld at this access level (EIA-930, as of 2026-11-30)."
export function historySummary(p) {
  try {
    if (!isObj(p) || p._entity !== 'grid_history') return null;
    const where = p.region || p.respondent || 'The grid';
    const span = p.start && p.end ? `, ${p.start} to ${p.end}` : '';
    const src = `(EIA-930${day10(p.as_of) ? `, as of ${day10(p.as_of)}` : ''})`;
    const rows = Array.isArray(p.rows) ? p.rows.filter(isObj) : [];
    const u = unitOf(p);
    if (rows.length) {
      const total = numv(p.rows_total) != null ? p.rows_total : rows.length;
      const head = `${where} ${whatOf(p)} by ${p.resample}${span} (${total} row${total === 1 ? '' : 's'})`;
      const last = rows[rows.length - 1];
      if (p.metric !== 'demand') {
        const mix = mixShares(last, p.fuels);
        return `${head}: newest ${last.period}${mix ? ` ${mix}` : ''}${p.rows_capped ? `; ${HISTORY_RANGE_WITHHELD}` : ''} ${src}.`;
      }
      const vals = rows.filter((r) => numv(r.value) != null);
      const lv = numv(last.value);
      const newest = `newest ${last.period}${lv != null ? ` ${fmtv(lv)} ${u}` : ''}`;
      if (p.rows_capped || vals.length < 2) {
        return `${head}: ${newest}${p.rows_capped ? `; ${HISTORY_RANGE_WITHHELD}` : ''} ${src}.`;
      }
      let lo = vals[0], hi = vals[0];
      for (const r of vals) { if (r.value < lo.value) lo = r; if (r.value > hi.value) hi = r; }
      return `${head}: ${newest}; range ${fmtv(lo.value)} ${u} (${lo.period}) to ${fmtv(hi.value)} ${u} (${hi.period}) ${src}.`;
    }
    // A taste: the newest row's value is the published headline.
    const h = isObj(p.taste) && isObj(p.taste.headline) ? p.taste.headline : null;
    if (!h || h.value == null || h.value === '') return null;
    const total = numv(p.rows_total);
    const head = `${where} ${whatOf(p)} by ${p.resample}${span}${total != null ? ` (${total} row${total === 1 ? '' : 's'})` : ''}`;
    const val = typeof h.value === 'number' ? `${fmtv(h.value)} ${u}` : String(h.value);
    return `${head}: newest ${h.window || 'row'} ${val}; ${total != null && total <= 1 ? 'nothing else is withheld' : HISTORY_RANGE_WITHHELD} ${src}.`;
  } catch (_e) { return null; }
}

// The direct call for a history step that did not answer inside the plan: the same window, one tool.
export function historyDirectCall(args) {
  const a = isObj(args) ? args : {};
  const keep = ['iso', 'metric', 'start', 'end', 'resample', 'agg'].filter((k) => a[k] != null).map((k) => `${k}=${a[k]}`);
  return `get_grid_data ${keep.join(' ')}`.trim();
}
