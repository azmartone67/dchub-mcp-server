// facility-preview-names.mjs -- a keyless search_facilities preview whose total is withheld names no facility.
//
// WHY. Owner 2026-12-06 ("hold names in facility-search previews too"), after the pipeline hold (lib/named-rows-lead.mjs
// pipelinePreviewNamesHeld, Grok 2026-12-05): a keyless preview showed "Equinix FR4 - Frankfurt, West (Equinix) and 2
// more facilities shown" and the colocation answers listed "Facilities on record for "Frankfurt": Equinix FR4 ...;
// Cogent Frankfurt; Equinix FR2.6" while the rest of the list was withheld.
//
// RULE (the same one the pipeline hold uses). A search_facilities PREVIEW whose total is withheld (unknown, or more than
// the rows shown) drops each row's name, operator, slug, id and address; the rows keep city, state, country, status,
// dates and verification. The payload carries names_withheld, and every answer built from it says the count and
// FACILITY_NAMES_HELD instead of names. Unchanged: a keyed (full) read, and a preview that shows its whole known count.
//
// Markers. Only the keyless-preview markers count (preview_is_partial, trial_preview, status gated_preview, citation or
// provenance completeness partial_preview, a "Preview" note, preview_scope, a `_<list>_total_available` /
// `_<list>_total_in_*` sibling). A keyed read carries none of them (live 2026-12-06: completeness "unrestricted", no
// total sibling). A plan step arrives already redacted (execute_plan steps loop back through the same tool chain), so
// the names_withheld marker alone counts as held.
// Pure; nothing here throws.

export const FACILITY_NAMES_HELD = 'facility names and operators are withheld at this access level';

// Owner 2026-12-08 ("Show names, keep DCPI"), after Grok's Coloprice head-to-head (DC Hub 89/150 vs 99/150): the keyless
// preview's only loss driver was this hold. Keyless facility previews name their rows again (name, operator, city, as
// before 2026-12-06); the backend preview still trims addresses, specs and the rows past the preview, and the keyless
// DCPI hold (lib/dcpi-hold-verdicts.mjs) is unchanged. DCHUB_PREVIEW_NAMES_HOLD=1 restores the hold, no deploy needed.
export function previewNamesHoldOn(env = process.env) {
  return String((env && env.DCHUB_PREVIEW_NAMES_HOLD) || '').trim() === '1';
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ROW_LISTS = ['data', 'facilities', 'results'];
// What names a facility row (or lets a reader look it up by name).
export const FACILITY_NAME_KEYS = ['name', 'facility_name', 'display_name', 'title', 'provider', 'operator', 'owner',
  'tenant', 'developer', 'company', 'brand', 'slug', 'id', 'facility_id', 'url', 'website', 'page_url', 'facility_url',
  'address', 'street', 'street_address', 'address_line', 'postal_code', 'zip', 'description', 'notes'];

function rowListKey(p) {
  for (const k of ROW_LISTS) if (Array.isArray(p[k])) return k;
  return null;
}

function partial(o) { return isObj(o) && o.completeness === 'partial_preview'; }

/** True when p is a keyless facility-search preview whose total is withheld and whose rows still name facilities, or a
 *  body this module already redacted. */
export function facilityPreviewNamesHeld(p, env = process.env) {
  if (!isObj(p)) return false;
  if (typeof p.names_withheld === 'string' && p.names_withheld) return true;
  if (!previewNamesHoldOn(env)) return false;
  const key = rowListKey(p);
  if (!key) return false;
  const rows = p[key];
  const siblings = Object.keys(p).filter((k) => k.startsWith(`_${key}_total_`));
  const preview = p.preview_is_partial === true || p.trial_preview === true || p.status === 'gated_preview'
    || partial(p.citation) || partial(p.provenance) || isObj(p.preview_scope)
    || (typeof p.note === 'string' && /^Preview\b/.test(p.note)) || siblings.length > 0;
  if (!preview) return false;
  if (!rows.some((r) => isObj(r) && FACILITY_NAME_KEYS.some((k) => typeof r[k] === 'string' && r[k].trim()))) return false;
  const total = (isObj(p.preview_scope) ? num(p.preview_scope.total) : null)
    ?? siblings.map((k) => num(p[k])).find((v) => v != null)
    ?? num(p.total_matching) ?? num(p.total) ?? num(p.count);
  return total == null || total > rows.length;
}

/** The count said in place of names: "3 of 5 facilities shown in this preview", or, with no total, "3 preview rows
 *  shown (the full count is withheld)". Never "3 facilities" alone: preview rows are not a facility count
 *  (test/colocation-answer-preview-count). */
export function facilityHeldCount(p) {
  if (!isObj(p)) return '';
  const key = rowListKey(p);
  const shown = key ? p[key].length : 0;
  const total = previewTotal(p);
  return total != null && total > shown
    ? `${shown} of ${total.toLocaleString('en-US')} facilities shown in this preview`
    : `${shown} ${shown === 1 ? 'row' : 'rows'} shown in this preview (total withheld)`;
}

/** The full matching count a facility preview states, wherever it states it: preview_scope.total, the row list's
 *  `_<list>_total_available` sibling, or provenance.preview.total. null when none is served. Every count line of a
 *  facility preview reads this one number, so no answer says "3 of 5 shown" beside "the total was not served"
 *  (Grok 2026-12-07 POWER daily, NEW 2). */
export function previewTotal(p) {
  if (!isObj(p)) return null;
  const key = rowListKey(p);
  const prov = isObj(p.provenance) && isObj(p.provenance.preview) ? p.provenance.preview : null;
  return (isObj(p.preview_scope) ? num(p.preview_scope.total) : null)
    ?? Object.keys(p).filter((k) => key && k.startsWith(`_${key}_total_`)).map((k) => num(p[k])).find((v) => v != null)
    ?? (prov ? num(prov.total) : null) ?? null;
}

/** A copy of p with the rows' naming fields dropped and names_withheld set. */
export function redactPreviewFacilityResult(p) {
  if (!isObj(p)) return p;
  const out = { ...p };
  for (const k of ROW_LISTS) {
    if (!Array.isArray(out[k])) continue;
    out[k] = out[k].map((r) => {
      if (!isObj(r)) return r;
      const c = { ...r };
      for (const n of FACILITY_NAME_KEYS) delete c[n];
      return c;
    });
  }
  out.names_withheld = `Preview: ${FACILITY_NAMES_HELD}.`;
  return out;
}

/** A direct search_facilities tool result: structuredContent and every JSON text block whose rows are held. At the
 *  hook only structuredContent may carry the preview markers, so a held structuredContent also holds the blocks' rows. */
export function redactPreviewFacilityToolResult(result, split) {
  try { return redactToolResult(result, split); } catch (_e) { return result; }
}
function redactToolResult(result, split) {
  if (!isObj(result)) return result;
  const sc = isObj(result.structuredContent) ? result.structuredContent : null;
  const scHeld = !!sc && facilityPreviewNamesHeld(sc) && typeof sc.names_withheld !== 'string';
  let changed = false;
  const content = Array.isArray(result.content) ? result.content.map((b) => {
    if (!b || b.type !== 'text' || typeof b.text !== 'string' || typeof split !== 'function') return b;
    let sp = null;
    try { sp = split(b.text); } catch (_e) { sp = null; }
    if (!sp || !isObj(sp.json)) return b;
    const j = sp.json;
    if (typeof j.names_withheld === 'string') return b;
    if (!(facilityPreviewNamesHeld(j) || (scHeld && rowListKey(j)))) return b;
    changed = true;
    return { ...b, text: (sp.head || '') + JSON.stringify(redactPreviewFacilityResult(j)) + (sp.rest || '') };
  }) : result.content;
  if (!scHeld && !changed) return result;
  return { ...result, content, ...(scHeld ? { structuredContent: redactPreviewFacilityResult(sc) } : {}) };
}

/** execute_plan steps: each search_facilities step whose result is held gets a redacted copy (belt and braces; the
 *  loopback already redacted it). Mutates the entries' result, never the step list. */
export function redactPreviewFacilitySteps(executed) {
  if (!Array.isArray(executed)) return executed;
  for (const e of executed) {
    if (!e || e.tool !== 'search_facilities') continue;
    let r = e.result;
    let str = false;
    if (typeof r === 'string') { try { r = JSON.parse(r); str = true; } catch (_e) { continue; } }
    if (!isObj(r) || typeof r.names_withheld === 'string' || !facilityPreviewNamesHeld(r)) continue;
    const red = redactPreviewFacilityResult(r);
    e.result = str ? JSON.stringify(red) : red;
  }
  return executed;
}
