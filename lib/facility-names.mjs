// facility-names.mjs -- planner 5.43: a facility row is said as provider + name, and a city-only row ranks last.
//
// WHY. Grok's daily MCP leadership note (2026-11-18, item 10; Nov 17 item 4): the Ashburn colocation lead read "Level 3
// Ashburn, Ashburn II, VA, United States, Ashburn III, VA, United States" (Vantage's campuses with no operator and the
// directory's address tail), and the Atlanta lead's first row was "Atlanta, GA" (slug flexential-atlanta-ga-...), which
// displaced the QTS and Flexential rows with real names and was the one get_facility read.
//
// WHAT.
//   * facilityDisplayName(row): provider + name ("Vantage Ashburn II", the provider's corporate tail dropped), with a
//     trailing ", <ST>, United States" removed; the provider is not repeated when the name already starts with it.
//   * cityOnlyName(row): the row's own name is only a place ("Atlanta, GA", "Ashburn"), not a facility name.
//   * namedFirst(rows): rows with a facility name first, city-only rows after, each group in its original order.
// Pure; nothing here throws.

const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

const US_TAIL_RE = /,\s*(?:[A-Z]{2},\s*)?(?:United States(?: of America)?|USA|US)\s*$/;
// "Atlanta, GA", "Ashburn, Virginia", "Atlanta": a place and nothing else.
const PLACE_ONLY_RE = /^[A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*){0,3}(?:,\s*(?:[A-Z]{2}|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?))?$/;

// "Vantage Data Centers" -> "Vantage", "Lumen Technologies" -> "Lumen": the name a reader knows the operator by.
const PROVIDER_TAIL_RE = /(?:,?\s+(?:Data\s+Cent(?:er|re)s?|Technologies|Holdings|Group|Inc\.?|LLC|L\.L\.C\.|Corp(?:oration)?\.?|Ltd\.?|Co\.?))+$/i;
export function shortProvider(name) {
  const n = one(name);
  const s = n.replace(PROVIDER_TAIL_RE, '').trim();
  return s || n;
}

function baseName(r) {
  return one(r && r.name).replace(US_TAIL_RE, '').trim();
}

/** True when the row's name is only a city (and state), the same as its city field or with no facility word. */
export function cityOnlyName(r) {
  try {
    const n = baseName(r);
    if (!n) return false;
    const city = one(r.city);
    if (city && (n.toLowerCase() === city.toLowerCase() || n.toLowerCase().startsWith(`${city.toLowerCase()},`))) {
      return PLACE_ONLY_RE.test(n) && !/\d/.test(n);
    }
    // No city field: a "City, ST" shape is a place.
    return /^[A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*){0,3},\s*[A-Z]{2}$/.test(n);
  } catch (_e) { return false; }
}

/** "Vantage Ashburn II": provider + name, the address tail removed; the slug when the row has no name. */
export function facilityDisplayName(r) {
  try {
    const n = baseName(r);
    if (!n) return one(r && r.slug);
    const pv = shortProvider(one(r.provider) || one(r.operator) || one(r.provider_name));
    if (!pv) return n;
    const head = pv.toLowerCase().split(/\s+/)[0];
    return n.toLowerCase().startsWith(head) ? n : `${pv} ${n}`;
  } catch (_e) { return one(r && (r.name || r.slug)); }
}

/** Named rows first, city-only rows after (a stable partition). */
export function namedFirst(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return [...list.filter((r) => !cityOnlyName(r)), ...list.filter((r) => cityOnlyName(r))];
}

// Grok 2026-12-08 FIBER NEW 1a: a preview listed "Equinix DA11 Dallas, Equinix DA11 - Dallas": the building and its twin
// page. Rows are one building when they share a canonical (twin keeper) slug, or their shown name and city match once
// punctuation and spacing are dropped. The first row of each building is kept, order kept. Pure.
const buildingKey = (r, ignoreSelfKeeper = false) => {
  if (!r || typeof r !== 'object') return '';
  const keeper = r.canonical_slug || r.keeper_slug || r.twin_of;
  // A keyed row carries canonical_slug = its own slug: that names no twin, so the name decides (searchTwinDedupe only).
  if (typeof keeper === 'string' && keeper && !(ignoreSelfKeeper && keeper === r.slug)) return `slug:${keeper}`;
  const nm = facilityDisplayName({ name: r.name || r.facility_name || '', provider: r.operator || r.provider || '', slug: r.slug }) || '';
  const k = `${nm} ${r.city || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter((w, i, a) => a.indexOf(w) === i).join(' ');
  return k ? `name:${k}` : '';
};
export function distinctBuildings(rows) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter((r) => {
    const k = buildingKey(r);
    if (!k) return true;
    const sk = r && r.slug ? `slug:${r.slug}` : null;
    if (seen.has(k) || (sk && seen.has(sk))) return false;
    seen.add(k);
    if (sk) seen.add(sk);
    return true;
  });
}

// Grok 2026-12-09 recheck NEW 1a: search_facilities itself (not only execute_plan's rows) lists one row per building.
// The twin rows dropped are counted in twin_rows_merged; `count` follows the rows shown. Pure; returns `out` untouched
// when nothing collapses. Kill: DCHUB_SEARCH_TWIN_DEDUPE=0.
export function searchTwinDedupe(out, env = process.env) {
  try {
    if (/^(0|false|no|off)$/i.test(String((env && env.DCHUB_SEARCH_TWIN_DEDUPE) || ''))) return out;
    if (!out || typeof out !== 'object' || Array.isArray(out) || !Array.isArray(out.data)) return out;
    // A full listing is stricter than a 3-row preview: two rows merge on a shared twin keeper, or on a matching name
    // that carries a building code (a digit: DA11, DC2), so two generic "Data Center" rows in one city both stay.
    // Grok 2026-12-09 /mcp/claude + /mcp/chatgpt recheck: a keyed row's own-slug canonical_slug kept both DA11 rows, and
    // the twin (9f840cdb) is the one holding 18 MW. A merged twin now fills the kept row's empty fields, never overwrites.
    const seen = new Map();   // key -> index in kept
    const kept = [];
    const empty = (v) => v === null || v === undefined || v === '';
    for (const r of out.data) {
      const k = buildingKey(r, true);
      const sk = r && r.slug ? `slug:${r.slug}` : null;
      const eligible = !!k && (k.startsWith('slug:') || /\d/.test(k));
      const at = eligible ? (seen.has(k) ? seen.get(k) : (sk && seen.has(sk) ? seen.get(sk) : -1)) : -1;
      if (at >= 0) {
        const keep = kept[at];
        if (keep && typeof keep === 'object' && r && typeof r === 'object') {
          let filled = null;
          for (const [f, v] of Object.entries(r)) {
            if (!empty(v) && f in keep && empty(keep[f])) { filled = filled || { ...keep }; filled[f] = v; }
          }
          if (filled) kept[at] = filled;
        }
        continue;
      }
      const i = kept.push(r) - 1;
      if (eligible) seen.set(k, i);
      if (sk) seen.set(sk, i);   // a kept row's own slug is a keeper a later twin can point at
    }
    const dropped = out.data.length - kept.length;
    if (!dropped) return out;
    const res = { ...out, data: kept, twin_rows_merged: dropped };
    if (typeof out.count === 'number' && out.count === out.data.length) res.count = kept.length;
    return res;
  } catch (_e) { return out; }
}
