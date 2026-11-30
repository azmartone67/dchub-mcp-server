// compact-rows.mjs: get_refined_queue compact=true / fields=[...] (2026-11-30).
//
// Mistral evaluator verdict 2026-11-29 (mistral-large-latest): the same
// provenance and deprecation text repeats on every result row. dchub-backend
// be#9662 added compact=1 / fields= to /api/v1/interconnection-queue/refined;
// this is the same rule on the MCP side, and it runs HERE rather than at the
// backend because this server masks rows after the backend answers (MISO/SPP
// identity hold, _<f>_in_pro markers, the anon trim and the depth gate). A
// field the backend moved into row_defaults would have escaped those masks.
// So the tool never forwards these two arguments; compactRowsStep runs on the
// FINAL result, after every mask and envelope step.
//
// Lossless: a row rebuilds as {...row_defaults, ...row_defaults_by_iso[row.iso], ...row}.
// A field moves only when EVERY row carries it with the same value; keys that
// start with "_", the gated/locked fields and the identity-hold markers never
// move, so a withheld null stays on the row _locked_fields points at.

export const COMPACT_ROW_TOOLS = Object.freeze(new Set(['get_refined_queue']));
const ROWS_KEY = 'results';
const GROUP_BY = 'iso';
const NEVER_MOVE = new Set(['iso', 'identity_withheld', 'identity_withheld_reason',
  'capacity_mw', 'estimated_ttp_months', 'fiber_km', 'lat', 'lng', 'representative_point',
  'site_evaluation_handoff', 'candidate_id', 'project_name', 'queue_id',
  'completion_probability', 'completion_probability_p05', 'completion_probability_p95', 'is_credible']);

const _key = (v) => JSON.stringify(v === undefined ? null : v, (k, x) =>
  (x && typeof x === 'object' && !Array.isArray(x))
    ? Object.keys(x).sort().reduce((o, kk) => { o[kk] = x[kk]; return o; }, {})
    : x);
const _has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function _keepSet(body) {
  const keep = new Set(NEVER_MOVE);
  const lf = body && Array.isArray(body._locked_fields) ? body._locked_fields : [];
  for (const f of lf) {
    if (typeof f !== 'string') continue;
    keep.add(f.replace(/^results\[\]\./, ''));
  }
  return keep;
}
const _movable = (f, keep) => !keep.has(f) && !String(f).startsWith('_');

// Pure: { rows, defaults, byGroup }.
export function compactRows(rowsIn, { groupBy = GROUP_BY, keep = new Set(NEVER_MOVE) } = {}) {
  const rows = (Array.isArray(rowsIn) ? rowsIn : []).filter((r) => r && typeof r === 'object' && !Array.isArray(r))
    .map((r) => ({ ...r }));
  if (rows.length < 2) return { rows, defaults: {}, byGroup: {} };
  const fields = [];
  for (const r of rows) for (const f of Object.keys(r)) if (!fields.includes(f)) fields.push(f);
  const same = (members, f) => {
    if (!_has(members[0], f)) return false;
    const k0 = _key(members[0][f]);
    return members.every((r) => _has(r, f) && _key(r[f]) === k0);
  };
  const defaults = {};
  for (const f of fields) if (_movable(f, keep) && f !== groupBy && same(rows, f)) defaults[f] = rows[0][f];
  const byGroup = {};
  if (groupBy) {
    let groups = new Map();
    for (const r of rows) {
      const g = r[groupBy];
      if (typeof g !== 'string' && typeof g !== 'number') { groups = null; break; }
      if (!groups.has(String(g))) groups.set(String(g), []);
      groups.get(String(g)).push(r);
    }
    if (groups && groups.size > 1) {
      // A field moves for a group when every member carries one value. If every
      // group qualifies it moves for all of them (a one-row group included);
      // otherwise only for groups of two or more rows, so a field only some ISOs
      // carry (ERCOT's ercotqueue_provenance in a mixed result) is still said
      // once for those ISOs. Rows of a group where it did not move keep it, so
      // the rebuild stays lossless. Same rule as dchub-backend util/compact_rows.py.
      for (const f of fields) {
        if (!_movable(f, keep) || f === groupBy || _has(defaults, f)) continue;
        let per = [...groups].filter(([, members]) => same(members, f));
        if (per.length < groups.size) per = per.filter(([, members]) => members.length >= 2);
        for (const [g, members] of per) {
          (byGroup[g] ||= {})[f] = members[0][f];
          for (const r of members) delete r[f];
        }
      }
    }
  }
  for (const r of rows) for (const f of Object.keys(defaults)) delete r[f];
  return { rows, defaults, byGroup };
}

function _wantCompact(args) {
  const v = args && args.compact;
  return v === true || /^(1|true|yes)$/i.test(String(v ?? ''));
}
function _wantedFields(args) {
  const v = args && args.fields;
  const list = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(',') : []);
  return list.map((x) => String(x).trim()).filter(Boolean);
}

// Pure on a parsed body: the compacted body, or the same object when nothing applies.
export function compactBody(body, args) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body[ROWS_KEY])) return body;
  const wantC = _wantCompact(args);
  const wanted = _wantedFields(args);
  if (!wantC && !wanted.length) return body;
  let rows = body[ROWS_KEY];
  const before = JSON.stringify(rows).length;
  const out = { ...body };
  const meta = { rows_key: ROWS_KEY };
  if (wanted.length) {
    const w = new Set(wanted);
    const seen = new Set();
    rows = rows.map((r) => {
      if (!r || typeof r !== 'object' || Array.isArray(r)) return r;
      const o = {};
      for (const [k, v] of Object.entries(r)) {
        seen.add(k);
        // the group key, and a withheld field's own markers, ride along with what was asked
        if (w.has(k) || k === GROUP_BY || [...w].some((f) => k === `_${f}_in_pro` || k === `_${f}_withheld`)) o[k] = v;
      }
      return o;
    });
    meta.fields = [...w].sort();
    const unknown = [...w].filter((f) => !seen.has(f)).sort();
    if (unknown.length) meta.fields_unknown = unknown;
  }
  if (wantC) {
    const { rows: r2, defaults, byGroup } = compactRows(rows, { groupBy: GROUP_BY, keep: _keepSet(body) });
    rows = r2;
    if (Object.keys(defaults).length) out.row_defaults = defaults;
    if (Object.keys(byGroup).length) out[`row_defaults_by_${GROUP_BY}`] = byGroup;
    meta.rebuild = '{...row_defaults' + (Object.keys(byGroup).length ? `, ...row_defaults_by_${GROUP_BY}[row.${GROUP_BY}]` : '') + ', ...row}';
  }
  out[ROWS_KEY] = rows;
  meta.row_bytes_before = before;
  meta.row_bytes_after = JSON.stringify(rows).length;
  out._compact = meta;
  return out;
}

// The final step on a tool result: structuredContent and every JSON text item
// that carries the rows. Never throws; never touches an error result.
export function compactRowsStep(result, name, args) {
  try {
    if (!COMPACT_ROW_TOOLS.has(name) || !result || result.isError) return result;
    if (!_wantCompact(args) && !_wantedFields(args).length) return result;
    const out = { ...result };
    if (out.structuredContent && typeof out.structuredContent === 'object') {
      out.structuredContent = compactBody(out.structuredContent, args);
    }
    if (Array.isArray(out.content)) {
      out.content = out.content.map((item) => {
        if (!item || item.type !== 'text' || typeof item.text !== 'string') return item;
        const t = item.text.trim();
        if (!t.startsWith('{')) return item;
        let parsed;
        try { parsed = JSON.parse(t); } catch (_) { return item; }
        const c = compactBody(parsed, args);
        return c === parsed ? item : { ...item, text: JSON.stringify(c) };
      });
    }
    return out;
  } catch (_) {
    return result;
  }
}

// The arguments this server must NOT forward to the backend (see the header).
export function withoutCompactArgs(a) {
  if (!a || typeof a !== 'object') return a;
  const { compact: _c, fields: _f, ...rest } = a;
  return rest;
}

