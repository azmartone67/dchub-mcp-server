// project-names.mjs -- planner 5.88: one display name for a pipeline project, wherever the planner prints a row.
//
// WHY. Live 2026-12-05: "What data center projects are planned in Midland, the Upper Peninsula and Williston?" named
// "Hyperscale Data signs 20MW capacity agreement with neocloud customer at its Michigan data center Could scale up to
// 52MW", an article headline stored as the project's name. A Texas answer printed "Frontier Campus 1.4 GW (Vantage,
// construction, MW withheld ...)": the name said the figure the same line said was withheld.
//
// WHAT.
//   * pipelineProjectName(row): the row's own project name when it is a name, with any size in it removed; else company
//     and place ("Hyperscale Data — Michigan"). A headline, a sentence or a site note is not a name.
//   * uniqueNames(list): the list without repeats (two articles on one project give one name).
// Pure; nothing here throws. facility-names.mjs does the same job for operating-site rows.

const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

// "1.4 GW", "+600MW", "(up to 200 MW)", "4.25 IT-GW". The figure stays in the row's own MW field, for who can read it.
const SIZE = String.raw`(?:(?:up\s+to|approx\.?|about|over)\s+)?[+~]?\d[\d,.]*\s*-?\s*(?:IT[\s-]?)?(?:MW|GW|kW|megawatts?|gigawatts?)\b`;
const SIZE_PAREN_RE = new RegExp(String.raw`\s*\(\s*${SIZE}\s*\)`, 'gi');
const SIZE_RE = new RegExp(String.raw`(?:\s*[-–—,:]\s*|\s+|^)${SIZE}`, 'gi');
const stripSize = (s) => s.replace(SIZE_PAREN_RE, '').replace(SIZE_RE, '').replace(/\s+/g, ' ').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').trim();

// The small words a project name may hold in lower case; any other lower-case word makes it a sentence or a headline.
const NAME_LOWER = new Set(['a', 'an', 'and', 'at', 'by', 'de', 'del', 'for', 'in', 'la', 'le', 'near', 'of', 'on', 'the', 'to', 'und',
  'data', 'center', 'centers', 'centre', 'centres', 'campus', 'campuses', 'building', 'buildings', 'site', 'phase', 'project', 'expansion']);
// Title-case headlines ("Crusoe Expands Abilene AI Campus With ...", "Digital Edge to Develop ...", "HIVE Is Scaling ...").
const HEADLINE_VERB_RE = /\b(?:(?:to|could|will|may|would)\s+(?:build|develop|acquire|buy|invest|deploy|launch|open|expand|supply|enter|lease|power|sell)|signs?|signed|plans\s+(?!for\b)\S+|planned|planning|targets|expands|acquires|acquired|announces|announced|launches|launched|opens|unveils|breaks\s+ground|lands|secures|files|is\s+\w+ing|eyes|eyed|invests|raises|closes|adds|buys|leases|proposed|proposes|approved|approves|withdraws|wins)\b/i;
const SENTENCE_RE = /[;?!]|\.\s+[A-Z]|\.$|<=|>=|\$\s?\d/;

/** True when the text reads as a project's name, not an article headline, a sentence or a site note. */
export function isProjectName(text) {
  const t = one(text);
  if (!t || t.length > 80 || SENTENCE_RE.test(t) || HEADLINE_VERB_RE.test(t) || /^\d[\d.,]*\s*-?\s*(?:MW|GW)\b/i.test(t)) return false;
  return t.split(/[\s/]+/).every((w) => {
    const b = w.replace(/^[("'“‘[]+|[)"'”’\],.:]+$/g, '');
    return !/^[a-zà-ÿ]/.test(b) || NAME_LOWER.has(b) || /[A-Z]/.test(b);
  });
}

const NO_PLACE_RE = /^(?:multiple\s+(?:markets|locations|sites)|united\s+states|usa?|unknown|n\/?a|none|null|various|undisclosed)$/i;
const placeOf = (s) => {
  const p = one(s).replace(/,\s*(?:United\s+States(?:\s+of\s+America)?|USA)$/i, '');
  return NO_PLACE_RE.test(p) ? '' : p;
};

/** "Frontier Campus", "Hyperscale Data — Michigan"; '' when the row names neither a project nor a company. */
export function pipelineProjectName(r) {
  try {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return '';
    // Grok 2026-12-07 (POWER daily, NEW 3): a row whose names a preview holds (lib/named-rows-lead.mjs) has a developer
    // on record that this access level withholds; "Undisclosed developer" said the record had none.
    if (r.names_withheld === true) {
      const pl = placeOf(r.market) || placeOf([one(r.city), one(r.state)].filter(Boolean).join(', ')) || placeOf(r.location);
      return pl ? `Project in ${pl} (developer withheld at this access level)` : '';
    }
    const raw = one(r.project) || one(r.name) || one(r.project_name);
    const co = one(r.company) || one(r.developer) || one(r.operator);
    // "Company — City, State" is the feed's own form; its place loses the country and its "Multiple Markets".
    const dash = /^(.{2,80}?)\s+—\s+(.+)$/.exec(raw);
    if (dash && (!co || dash[1].toLowerCase() === co.toLowerCase())) {
      const pl = placeOf(dash[2]);
      if (pl && pl.length <= 60 && !SENTENCE_RE.test(pl)) return `${dash[1]} — ${pl}`;
    } else if (raw && isProjectName(raw)) {
      const clean = stripSize(raw);
      if (clean) return clean;
    }
    const place = placeOf(r.market) || placeOf([one(r.city), one(r.state)].filter(Boolean).join(', ')) || placeOf(r.location);
    return co ? (place ? `${co} — ${place}` : `${co} (place not in record)`) : (place ? `Undisclosed developer — ${place}` : '');
  } catch (_e) { return ''; }
}

/** A record looked up by name keeps its registered name ("Stargate Abilene Expansion +600MW"); only a headline is replaced. */
export function lookupProjectName(r) {
  const raw = one(r && (r.name || r.project));
  return isProjectName(raw) ? raw : pipelineProjectName(r) || raw;
}

/** A name with any size in it removed ("Frontier Campus 1.4 GW" -> "Frontier Campus"); the name itself when nothing else is left. */
export function nameWithoutSize(s) { const t = one(s); return stripSize(t) || t; }

/** The list with empty entries and repeats removed, order kept. */
export function uniqueNames(list) { return [...new Set((Array.isArray(list) ? list : []).filter(Boolean))]; }
