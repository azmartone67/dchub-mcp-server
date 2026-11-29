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
].join('|'), 'i');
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
    const m = t.match(/\b(?:last|past)\s+(\d+|one|two|three|four|five|six|twelve|several)?\s*(years?|months?|weeks?|days?)\b/i);
    if (m) {
      const n = m[1] ? (WORDS[m[1].toLowerCase()] || parseInt(m[1], 10)) : 1;
      const unit = m[2].toLowerCase().replace(/s$/, '');
      days = n * (unit === 'year' ? 365 : unit === 'month' ? 30 : unit === 'week' ? 7 : 1);
    }
    const s = t.match(/\bsince\s+(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(\d{4})\b/i)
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
    const end = iso(now);
    const lim = historySpanLimit(metric, resample, agg);
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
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
