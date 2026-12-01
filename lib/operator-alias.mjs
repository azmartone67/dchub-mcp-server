// operator-alias.mjs — one operator, several names on file (head-to-head QA, 2026-12-01, fix 1).
//
// WHY. "Csquare sites in Denver" found none of them: the registry holds the Csquare portfolio under four
// provider names (Csquare: SFO only; Centersquare: 80 rows incl. DEN1/DEN2; Cyxtera: the pre-2024 names; Evoque: the
// other half of the 2024 merger). search_facilities operator=Csquare state=CO returned nothing, and query="Csquare
// Denver" matched an unrelated CenturyLink row.
//
// WHAT.
//   * operatorGroupFor(name): the alias group a provider name belongs to, or null.
//   * mergeGroupRows(responses, group, opts): the rows of one search per alias name, merged into one list. Rows are
//     deduped by slug, then by site code + city. Each row keeps the provider name it is filed under as
//     `operator_filed_as` and shows the group's display name as `operator_group`. A Cyxtera row outside the countries
//     the merged company kept (US, CA, GB) is left out: those sites went to other owners.
//   * The merged list never holds more rows than the largest single response did: a keyless preview stays a preview
//     (the row cap is the access gate, never widened by asking four times).
// Pure; nothing here throws.

export const OPERATOR_GROUPS = Object.freeze([
  Object.freeze({
    id: 'csquare',
    display: 'Csquare',
    names: Object.freeze(['Csquare', 'Centersquare', 'Cyxtera', 'Evoque']),
    // Cyxtera's sites outside these countries were not part of the 2024 Centersquare / Evoque combination.
    countries_for: Object.freeze({ Cyxtera: Object.freeze(['US', 'CA', 'GB', '']) }),
    note: 'Csquare (formerly Centersquare, which combined Cyxtera and Evoque in 2024): DC Hub files these sites under all four names, so all four were searched and merged.',
  }),
]);

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** The alias group a provider / operator name belongs to ("centersquare", "Cyxtera Den1 A" -> the Csquare group). */
export function operatorGroupFor(name) {
  const n = norm(name);
  if (!n) return null;
  for (const g of OPERATOR_GROUPS) {
    for (const a of g.names) {
      const an = norm(a);
      if (n === an || n.startsWith(an + ' ')) return g;
    }
  }
  return null;
}

/** The alias name of the group a row is filed under ("Evoque Data Center Solutions Allen Texas" -> "Evoque"). */
function filedAs(row, group) {
  const p = norm(row && (row.provider || row.operator));
  for (const a of group.names) { const an = norm(a); if (p === an || p.startsWith(an + ' ')) return a; }
  return null;
}

const SITE_CODE_RE = /\b([a-z]{2,3}\d{1,2})(?:[\s-]?([a-z]))?\b/;
function dedupeKey(row) {
  const nm = norm(row && row.name);
  const city = norm(row && row.city);
  const m = SITE_CODE_RE.exec(nm.replace(/\bdata center\b/g, ''));
  // A site code is unique within one operator ("Csquare SFO1" = "Centersquare Silicon Valley (SFO1)"), whatever city it is filed in.
  if (m) return `code:${m[1]}${m[2] || ''}`;
  return `name:${nm}|${city}`;
}

/** The rows of one search per alias name, merged. responses: [{ alias, body }] where body is the /api/v1/facilities
 *  envelope ({ data: [...], pagination }). Returns { rows, filed_as: {alias: n}, cap }. */
export function mergeGroupRows(responses, group, opts = {}) {
  const out = [];
  const seenSlug = new Set();
  const seenKey = new Set();
  const filed = {};
  let cap = 0;
  let capped = false;
  try {
    for (const r of Array.isArray(responses) ? responses : []) {
      const rows = r && isObj(r.body) && Array.isArray(r.body.data) ? r.body.data : [];
      if (rows.length > cap) cap = rows.length;
      // A response that served fewer rows than its own total is a capped (preview) read: the merge keeps that cap.
      const pg = r && isObj(r.body) && isObj(r.body.pagination) ? r.body.pagination : null;
      if (pg && Number.isFinite(pg.total) && pg.total > rows.length) capped = true;
      for (const row of rows) {
        if (!isObj(row)) continue;
        const alias = filedAs(row, group);
        if (!alias) continue;   // a substring hit on another operator ("Evoque" inside an unrelated name) is not ours
        const allowed = group.countries_for && group.countries_for[alias];
        if (allowed && !allowed.includes(String(row.country || '').toUpperCase())) continue;
        if (!row.name || /\bnone\b$/i.test(String(row.name))) continue;   // a placeholder row ("Csquare None")
        const slug = row.slug || row.canonical_slug || null;
        if (slug && seenSlug.has(slug)) continue;
        const key = dedupeKey(row);
        if (seenKey.has(key)) continue;
        if (slug) seenSlug.add(slug);
        seenKey.add(key);
        filed[alias] = (filed[alias] || 0) + 1;
        out.push({ ...row, operator_group: group.display, operator_filed_as: alias });
      }
    }
  } catch (_e) { /* merging must never throw */ }
  // The row cap: the caller's limit, and when any one search was a capped preview, no more rows than that search served.
  let limit = Number.isFinite(opts.limit) && opts.limit > 0 ? opts.limit : 0;
  if (capped && cap > 0) limit = limit > 0 ? Math.min(limit, cap) : cap;
  const rows = limit > 0 ? out.slice(0, limit) : out;
  return { rows, filed_as: filed, cap: capped ? cap : null, total_merged: out.length };
}

/** Run one search per alias name (search(params) -> body) and return the first body with the merged rows in place. */
export async function searchOperatorGroup(group, params, search) {
  const responses = await Promise.all(group.names.map(async (alias) => {
    try { return { alias, body: await search({ ...params, operator: alias }) }; } catch (_e) { return { alias, body: null }; }
  }));
  // The envelope kept is the one that served the most rows (its preview note and tier fields describe real rows).
  let base = null;
  for (const r of responses) {
    if (!isObj(r.body) || !Array.isArray(r.body.data)) continue;
    if (!base || r.body.data.length > base.body.data.length) base = r;
  }
  if (!base) return responses[0] ? responses[0].body : null;
  const reqLimit = Number(params && params.limit);
  const m = mergeGroupRows(responses, group, { limit: Number.isFinite(reqLimit) && reqLimit > 0 ? reqLimit : undefined });
  const body = { ...base.body, data: m.rows };
  if (isObj(base.body.pagination)) {
    body.pagination = { ...base.body.pagination, total: m.total_merged, next_offset: null, pages: 1 };
  }
  // A preview note states "showing N of M": restate it for the merged rows, or the tier gate trims to the wrong N.
  if (typeof body.note === 'string') {
    body.note = body.note.replace(/showing\s+\d+\s+of\s+\d+/i, `showing ${m.rows.length} of ${m.total_merged}`);
  }
  if (body.count !== undefined && body.count !== null) body.count = m.total_merged;
  // searched_names is a string, not an array: the preview gate counts arrays as withheld rows.
  body.operator_group = { display: group.display, searched_names: group.names.join(', '), rows_filed_as: m.filed_as, note: group.note };
  return body;
}

// The operators a planner question can name for the operator route: only operators filed under SEVERAL names, where
// a plain text or metro search misses most of their sites. Every other operator keeps the planner's existing route.
const OPERATOR_WORDS = OPERATOR_GROUPS.flatMap((g) => g.names.map((n) => [n.toLowerCase(), g.display]));
const OPERATOR_TEXT_RE = new RegExp('\\b(' + OPERATOR_WORDS.map(([w]) => w.replace(/ /g, '\\s+')).join('|') + ')\\b', 'i');
// The question is about that operator's sites: a plural site noun, or "where does X operate" / "X's footprint".
const SITES_NOUN_RE = /\b(?:data\s*cent(?:er|re)s|facilities|sites|campuses|locations|buildings|footprint|portfolio)\b|\bwhere\s+(?:does|do|is|are)\b/i;

/** The operator an operator-wide question names ("Which Csquare data centers are in Denver?" -> 'Csquare'), or null. */
export function operatorInText(text) {
  try {
    const t = String(text || '').slice(0, 600);
    const m = OPERATOR_TEXT_RE.exec(t);
    if (!m || !SITES_NOUN_RE.test(t)) return null;
    const w = m[1].toLowerCase().replace(/\s+/g, ' ');
    const hit = OPERATOR_WORDS.find(([k]) => k === w);
    return hit ? hit[1] : null;
  } catch (_e) { return null; }
}
