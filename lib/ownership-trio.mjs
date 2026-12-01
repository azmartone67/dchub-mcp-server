// ownership-trio.mjs -- operator, owner and developer: one source of truth per row, and the ownership lead
// (December plan 2026-12-01, item "owner").
//
// WHY. Live 2026-12-01 (QA-marked, keyless): search_facilities / get_pipeline name="Stargate Abilene" returned a row
// whose `ownership` block (dchub-backend util/ownership_trio.py) said developer and owner "not_in_record" while the
// SAME row's top-level `developer` said "Oracle/OpenAI". The backend documents why: the name lookup's legacy
// `developer` field is the row's provider, which is the operator, and it does not infer one role from another. So
// two fields on one row disagreed, and execute_plan's lead ("best match ... (developer Oracle/OpenAI; ...)") quoted
// the wrong one. "Who operates, who owns, and who is developing Stargate Abilene?" got no operator and no owner.
//
// WHAT. Pure helpers, nothing looked up or inferred:
//   * reconcileOwnershipRow(row): where a row carries `ownership`, that block is the truth. Top-level `developer`
//     takes ownership.developer's value (with developer_source_url and developer_as_of), or null with
//     developer_status "not_in_record" and a basis naming what the legacy value was. Rows with no `ownership` are
//     left as they are. get_facility, search_facilities and get_pipeline all pass through it.
//   * ownershipAsk(text): a who-owns / who-operates / who-develops question.
//   * ownershipLines(row, opts): "operator: ...", "owner: ...", "developer: ..." each with its source and as_of, or
//     "not in record", or "withheld at this access level". Operator is never copied into owner or developer.
//   * newestEvidence(row, opts): the newest evidence item on a row (record type, date, source, URL), or a status
//     that says "no record" or "withheld at this access level", never one for the other.

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const httpUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_e) { return ''; } };

export const NOT_IN_RECORD = 'not in record';
export const NO_RECORD = 'no record';
export const WITHHELD = 'withheld at this access level';
export const OWNERSHIP_ROLES = Object.freeze(['operator', 'owner', 'developer']);

/** Kill switch: DCHUB_OWNERSHIP_TRIO=0 leaves rows and leads as before. Default on. */
export function ownershipTrioOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_OWNERSHIP_TRIO) || '').trim());
}

// One role of the trio, normalised: { status: in_record | not_in_record | withheld, value, source_url, as_of }.
export function roleOf(row, role) {
  const own = isObj(row) && isObj(row.ownership) ? row.ownership : null;
  if (!own) return null;
  if (row.ownership_withheld === true || own.withheld === true || own[`${role}_withheld`] === true) {
    return { status: 'withheld', value: null, source_url: null, as_of: null };
  }
  const r = own[role];
  if (!isObj(r)) return { status: 'not_in_record', value: null, source_url: null, as_of: null };
  const st = one(r.status).toLowerCase();
  if (st === 'withheld' || r.value_withheld === true) return { status: 'withheld', value: null, source_url: null, as_of: null };
  const v = one(r.value);
  if (st === 'in_record' && v) return { status: 'in_record', value: v, source_url: httpUrl(r.source_url), as_of: day(r.as_of) };
  return { status: 'not_in_record', value: null, source_url: null, as_of: null };
}

/** Makes the row's top-level `developer` agree with ownership.developer (in place). Returns the row. */
export function reconcileOwnershipRow(row) {
  if (!isObj(row) || !isObj(row.ownership)) return row;
  const dev = roleOf(row, 'developer');
  const legacy = one(row.developer);
  if (dev.status === 'in_record') {
    row.developer = dev.value;
    row.developer_status = 'in_record';
    row.developer_source_url = dev.source_url;
    row.developer_as_of = dev.as_of;
    return row;
  }
  row.developer = null;
  row.developer_status = dev.status === 'withheld' ? 'withheld' : 'not_in_record';
  row.developer_source_url = null;
  row.developer_as_of = null;
  if (dev.status !== 'withheld') {
    const op = roleOf(row, 'operator');
    const named = legacy && op && op.value && op.value.toLowerCase() === legacy.toLowerCase()
      ? ` The name "${legacy}" on this row is its operator (ownership.operator), not a developer record.`
      : legacy ? ` The name "${legacy}" on this row is the provider DC Hub recorded, not a developer record with its own source.` : '';
    row.developer_basis = `not in record: DC Hub holds no developer record with its own source for this row.${named}`;
  }
  return row;
}

const ROW_KEYS = ['data', 'projects', 'results', 'pipeline', 'facilities', 'items'];

/** Reconciles every row of a tool payload (data / projects / results arrays, a data object, or the payload). */
export function reconcileOwnership(payload, env = process.env) {
  try {
    if (!ownershipTrioOn(env) || !isObj(payload)) return payload;
    reconcileOwnershipRow(payload);
    for (const k of ROW_KEYS) {
      const v = payload[k];
      if (Array.isArray(v)) for (const r of v) reconcileOwnershipRow(r);
      else if (isObj(v)) reconcileOwnershipRow(v);
    }
    return payload;
  } catch (_e) { return payload; }
}

// "who owns", "who operates", "who is developing", "owner of", "developer of", "who built".
const ASK_RE = /\bwho\s+(?:(?:is|are)\s+)?(?:owns?|owning|operates?|operating|run(?:s|ning)?|develop(?:s|ing|ed)?|buil(?:t|ds|ding)|behind)\b|\b(?:owners?|operators?|developers?|ownership)\s+(?:of|for|behind)\b|\bwho(?:'s|\s+is)\s+the\s+(?:owner|operator|developer)\b/i;

/** A who-owns / who-operates / who-develops question. Pure; never throws. */
export function ownershipAsk(text) {
  try { return ASK_RE.test(String(text || '').slice(0, 2000)); } catch (_e) { return false; }
}

function roleText(role, r) {
  if (!r || r.status === 'not_in_record') return `${role}: ${NOT_IN_RECORD}`;
  if (r.status === 'withheld') return `${role}: ${WITHHELD}`;
  const src = r.source_url ? `source ${r.source_url}` : `source ${NOT_IN_RECORD}`;
  const d = r.as_of ? `as of ${r.as_of}` : `date ${NOT_IN_RECORD}`;
  return `${role}: ${r.value} (${src}, ${d})`;
}

/** The three labelled lines for one row, or null when the row carries no ownership block. */
export function ownershipLines(row) {
  if (!isObj(row) || !isObj(row.ownership)) return null;
  return OWNERSHIP_ROLES.map((role) => roleText(role, roleOf(row, role)));
}

/** The trio as data: { operator, owner, developer } each normalised, or null. */
export function ownershipTrio(row) {
  if (!isObj(row) || !isObj(row.ownership)) return null;
  const out = {};
  for (const role of OWNERSHIP_ROLES) out[role] = roleOf(row, role);
  return out;
}

const RECORD_WORD = { pipeline_project: 'pipeline project record', facility: 'facility record', permit: 'permit record' };
const isWithheld = (row, key, locked) => row[`${key}_withheld`] === true || row[`_${key}_in_pro`] === true
  || (Array.isArray(locked) && locked.some((f) => String(f) === key));

/**
 * The newest evidence item on a row: { status, record_type, date, source, url }.
 * status "in_record" with the fields; "withheld" (said "withheld at this access level") when the row's source or
 * date was held back at this depth; "no_record" (said "no record") when the row names neither. A row's own
 * `evidence` / `permits` / `documents` list wins over its single source_url, newest dated item first.
 */
export function newestEvidence(row, { locked = null } = {}) {
  if (!isObj(row)) return { status: 'no_record', record_type: null, date: null, source: null, url: null };
  const lists = ['evidence', 'permits', 'documents', 'sources'].map((k) => row[k]).filter(Array.isArray);
  const items = [];
  for (const l of lists) {
    for (const it of l) {
      if (!isObj(it)) continue;
      const url = httpUrl(it.url || it.source_url || it.link);
      const date = day(it.date || it.as_of || it.filed || it.published || it.issued);
      if (!url && !date) continue;
      items.push({ status: 'in_record', record_type: one(it.record_type || it.type || it.kind) || null, date,
        source: one(it.agency || it.source || it.publisher) || (url ? hostOf(url) : null), url });
    }
  }
  if (items.length) {
    items.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return items[0];
  }
  const url = httpUrl(row.source_url);
  const date = day(row.as_of) || day(row.last_updated) || day(row.updated_at);
  const rt = one(row.record_type) || null;
  if (url || date) {
    return { status: 'in_record', record_type: rt, date, source: url ? hostOf(url) : null, url,
      ...(url ? {} : { url_status: isWithheld(row, 'source_url', locked) ? 'withheld' : 'no_record' }),
      ...(date ? {} : { date_status: isWithheld(row, 'as_of', locked) ? 'withheld' : 'no_record' }) };
  }
  const held = isWithheld(row, 'source_url', locked) || isWithheld(row, 'as_of', locked);
  return { status: held ? 'withheld' : 'no_record', record_type: rt, date: null, source: null, url: null };
}

/** The evidence item as words: "newest evidence: pipeline project record, 2026-02-10, openai.com, <url>". */
export function evidenceText(ev) {
  if (!isObj(ev) || ev.status === 'no_record') return `newest evidence: ${NO_RECORD}`;
  if (ev.status === 'withheld') return `newest evidence: ${WITHHELD}`;
  const parts = [RECORD_WORD[ev.record_type] || (ev.record_type ? `${ev.record_type} record` : 'record'),
    ev.date || `date ${ev.date_status === 'withheld' ? WITHHELD : NO_RECORD}`,
    ev.source || null,
    ev.url || `URL ${ev.url_status === 'withheld' ? WITHHELD : NO_RECORD}`].filter(Boolean);
  return `newest evidence: ${parts.join(', ')}`;
}

/** Where the row is: "Abilene, TX" from city + state, else the market when it names the place, else the state. */
export function placeOf(row) {
  if (!isObj(row)) return '';
  const city = one(row.city), st = one(row.state), county = one(row.county), mk = one(row.market);
  if (city) return [city, st].filter(Boolean).join(', ');
  if (mk && (!st || new RegExp(`\\b${st}$`, 'i').test(mk))) return mk;
  if (mk && st) return `${mk}, ${st}`;
  return [county, st].filter(Boolean).join(', ');
}

// ---- stage-by-state rollup -------------------------------------------------------------------------------------

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 10) / 10));
const STATE_RE = /,\s*([A-Z]{2})$/;

/**
 * Stage x state over the rows a pipeline step returned: per group the row count, MW stated by DC Hub's curated
 * pipeline (disclosed), MW stated in the linked article (reported; never summed with disclosed), and the rows
 * whose MW is not in record or withheld. Pure; null with no rows.
 */
export function stageStateRollup(rows, { mwWithheld = false } = {}) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const groups = new Map();
  for (const r of rows) {
    if (!isObj(r)) continue;
    const stage = one(r.status) || NOT_IN_RECORD;
    const m = STATE_RE.exec(one(r.market));
    const st = one(r.state) || (m ? m[1] : '') || 'state not in record';
    const k = `${st}|${stage}`;
    if (!groups.has(k)) groups.set(k, { state: st, stage, rows: 0, disclosed_mw: 0, disclosed_rows: 0, reported_mw: 0, reported_rows: 0, missing_rows: 0 });
    const g = groups.get(k);
    g.rows += 1;
    const mw = num(r.capacity_mw) ?? num(r.capacity) ?? num(r.stated_mw);
    if (mw == null || mw <= 0) g.missing_rows += 1;
    else if (r.confidence === 'reported') { g.reported_mw += mw; g.reported_rows += 1; } else { g.disclosed_mw += mw; g.disclosed_rows += 1; }
  }
  if (!groups.size) return null;
  const list = [...groups.values()].sort((a, b) => a.state.localeCompare(b.state) || a.stage.localeCompare(b.stage));
  const missWord = mwWithheld ? 'MW withheld at this access level' : `MW ${NOT_IN_RECORD}`;
  const text = 'By state and stage (the rows shown): ' + list.map((g) => `${g.state} ${g.stage}: ${g.rows} project${g.rows === 1 ? '' : 's'}, `
    + `disclosed ${g.disclosed_rows ? `${fmt(g.disclosed_mw)} MW` : 'none'}, reported ${g.reported_rows ? `${fmt(g.reported_mw)} MW` : 'none'}`
    + `${g.missing_rows ? `, ${g.missing_rows} with ${missWord}` : ''}`).join('; ')
    + '. Disclosed is the MW DC Hub\'s curated pipeline states; reported is the MW the linked article states, never summed with disclosed. A missing MW is not zero.';
  return { groups: list, text };
}
