// route-back.mjs — execute_plan names who owns what DC Hub does not hold (owner 2026-10-28).
//
// DC Hub is a neutral orchestration layer: it works alongside data, research, media and brokerage
// providers and does not replace them. execute_plan runs DC Hub's own tools, so for an intent that
// asks for something DC Hub does not hold (verified lease comps, paid research, editorial reporting,
// brokerage, a colocation RFP) the response gains ONE small field, route_back, and one plain sentence
// on answer_guide.
//
// WHERE THE WORDS COME FROM. Organisation names, each organisation's route line and what DC Hub
// supplies are READ from the Works with registry (dchub-backend data/partners_works_with.json, served
// at /api/v1/partners/works-with.json). This file holds the question side only: which words in an
// intent signal which need. Which organisation owns which need is a `needs` tag on the registry row, so
// editing the registry changes the output and no organisation name is typed here
// (test/route-back.test.mjs scans this file for that).
//
// NO NETWORK ON THE CALL PATH. The registry is fetched in the background by a serving process (armed in
// the listen callback, like the Capacity Source summary) and read synchronously from memory. A cold or
// unreadable registry means no route_back, never a wait and never a guess.
//
// Rules the emitted strings keep (enforced here at emit time and again in the tests): no partnership,
// agreement, pilot or endorsement wording; no superlatives; no directive words; no digits, prices or
// currency; no emoji. An entry that fails any of them is dropped, so a registry edit cannot put a banned
// word in front of an agent. Kill switch: DCHUB_PLAN_ROUTE_BACK=0 removes the field and the sentence.
//
// LINKS (owner 2026-11-09, decisions D1, D2, D4). A registry row may carry `url`: the organisation's own
// public page (an https link with no query). When it does, the entry gains `links: [{name, url}]`, a plain
// link with utm_source=dchub.cloud&utm_medium=agent appended here, so the organisation can see in its own
// analytics what DC Hub sent it. No redirect through DC Hub, no click counting, no fee. A row with no url,
// or a url that is not https, carries a query, or points at dchub.cloud, gets no link: never a guess.
// `owned_by` stays a list of names (its shape is unchanged for existing readers); `links` is parallel and
// present only when at least one owner has a valid url.
//
// ORDER (neutrality). When several organisations own a need they are listed alphabetically by name,
// never in registry order, and the sentence's route lines follow the same order.

export const ROUTE_BACK_WHERE = 'https://dchub.cloud/partners#works-with';
export const ROUTE_BACK_MAX_ENTRIES = 3;
export const ROUTE_BACK_MAX_OWNERS = 3;
export const ROUTE_BACK_PATH = '/api/v1/partners/works-with.json';

export function routeBackEnabled(env = process.env) {
  const v = String((env && env.DCHUB_PLAN_ROUTE_BACK) ?? '1').trim().toLowerCase();
  return !(v === '0' || v === 'off' || v === 'false' || v === 'no');
}

// ── the question side: deterministic, no LLM ───────────────────────────────
// Order is the order entries come out in (and the cap keeps the first three). Each rule is a list of
// patterns; any one match sets the need. Patterns are anchored on a verb or noun that asks for the
// thing, so "lease" or "market" alone does not trip a need.
// Building blocks of the specialist-lane patterns below (owner 2026-12-01).
// Load, demand and generation count only with a grid qualifier: "data center demand over the last three years" is a
// market question, not a grid-history one.
const GRID_WORDS = 'grid|(?:electric(?:ity)?|power|system|peak|hourly|ISO|RTO) (?:load|demand)|generation mix|fuel mix|LMPs?|nodal|interconnection|queues?|ISO|RTO|PJM|ERCOT|MISO|CAISO|SPP|NYISO|ISO-?NE';
const TIME_RANGE = String.raw`\b(?:(?:last|past|previous)\s+(?:\d+|few|several|two|three|six|twelve)\s+(?:days?|weeks?|months?|years?|hours?)|(?:by|per|each)\s+(?:month|week|day|hour|year)|time[- ]series|time range|date range|from \d{4}(?:-\d{2})?(?:-\d{2})? to \d{4}|between \d{4}(?:-\d{2})?(?:-\d{2})? and \d{4})\b`;
const ENERGY_ASSETS = 'power plants?|power stations?|generating (?:plants?|stations?|units?)|transmission lines?|(?:natural[- ]?)?gas pipelines?|oil pipelines?';
const EUROPE_WORDS = 'Europe|European|EU|EEA|France|French|Austria|Austrian|Netherlands|Dutch|Germany|German|Italy|Italian|Spain|Spanish|Portugal|Portuguese|Belgium|Belgian|Ireland|Irish|Poland|Polish|Denmark|Danish|Sweden|Swedish|Norway|Norwegian|Finland|Finnish|Switzerland|Swiss|Czechia|Czech|Greece|Greek|Paris|Lyon|Marseille|Vienna|Amsterdam|Rotterdam|Frankfurt|Berlin|Munich|Milan|Rome|Madrid|Barcelona|Lisbon|Brussels|Dublin|Warsaw|Copenhagen|Stockholm|Oslo|Helsinki|Zurich';
const EUROPE_RX = new RegExp(`\\b(?:${EUROPE_WORDS})\\b`);   // case-sensitive: "eu" or "french fries" in lower case do not count
const EU_GRID_TERMS = 'grid[- ]connections?|connection to the grid|grid connection queue|grid operators?|network operators?|grid tariffs?|network tariffs?|grid costs?|DSO|TSO|AI power';
const LAND_WORDS = 'cadastr\\w*|land regist(?:er|ry)|parcels?|plots?|zoning|planning (?:rules|zones?|constraints)|urban planning';
// A US street address: a house number, up to four words, then a capitalised street suffix (case-sensitive, so
// "100 MW in a way" is not an address).
const STREET_ADDRESS_RX = /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){1,4}(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ct|Court|Ln|Lane|Way|Pl|Place|Pkwy|Parkway|Hwy|Highway|Cir|Circle|Ter|Terrace|Trl|Trail|Pike|Sq|Square)\b/;
const ADDRESS_WORD_RX = /\b(?:street |site |property |parcel )?address\b/i;
const US_ZONING_RX = /\b(?:zoning|zoned|permits?|permitting|setbacks?|land[- ]use|entitlements?|by[- ]right)\b/i;
// Both halves must match: a zoning or permit word, and a street address (or the word address).
const US_ADDRESS_ZONING = Object.freeze({ test: (t) => US_ZONING_RX.test(t) && (STREET_ADDRESS_RX.test(t) || ADDRESS_WORD_RX.test(t)) });
// The same lane for a parcel named without an address (Grok 2026-12-04: "33.43,-112.35 in Goodyear AZ, what is the
// parcel zoning?" was routed nowhere). Zoning words only, not permits, and a parcel word or a coordinate pair with a
// western longitude. A question about a state's or city's zoning rules names neither and stays out.
const ZONING_ONLY_RX = /\b(?:zoning|zoned|rezon(?:e|ed|ing)|setbacks?|by[- ]right)\b/i;
const PARCEL_WORD_RX = /\b(?:parcels?|APN|tax lot|tract of land|lot number)\b/i;
const WEST_POINT_RX = /\b(?:1[89]|[2-6]\d|7[01])\.\d+\s*,\s*-(?:6[5-9]|[7-9]\d|1[0-7]\d)(?:\.\d+)?\b/;
const US_PARCEL_ZONING = Object.freeze({ test: (t) => ZONING_ONLY_RX.test(t) && (PARCEL_WORD_RX.test(t) || WEST_POINT_RX.test(t)) });

// 5.88: one parcel's zoning ("What is the zoning for parcel 137-12-002 in Maricopa County?"). DC Hub does not hold it. A
// question that also asks about restrictions, a moratorium or permits has a DC Hub read and is not only this.
const ONE_PARCEL_RX = /\b(?:parcel|APN|tax lot|lot number)\b/i;
const LOCAL_RULE_RX = /\bmoratori|\brestrict|\bpermit/i;
export function parcelZoningAsk(text) {
  const t = String(text || '').slice(0, 2000);
  return ZONING_ONLY_RX.test(t) && ONE_PARCEL_RX.test(t) && !LOCAL_RULE_RX.test(t);
}
/** The answer to that question when no state or point scopes a read: what is not held, and who to ask. `rb` = buildRouteBack(). */
export function parcelZoningAnswer(rb) {
  const who = [...new Set(((rb && Array.isArray(rb.entries) && rb.entries) || []).flatMap((e) => (e && Array.isArray(e.owned_by) ? e.owned_by : [])))];
  const headline = `DC Hub does not hold this parcel's zoning. ${who.length ? `Ask ${who.join(' or ')} (links in this answer), or the` : 'Ask the'} county or city planning and zoning office.`;
  return { kind: 'parcel_zoning', headline, verdict: null, evidence: [], source: 'Source: DC Hub (dchub.cloud)', not_established: ["The parcel's zoning designation is not held by DC Hub."] };
}

export const NEED_RULES = Object.freeze([
  { id: 'brokerage_deal_execution', rx: [
    /\bbroker(?:s|age|ing)?\b/i,
    /\btenant[- ]rep(?:resentation|resentative|s)?\b/i,
    /\blandlord[- ]rep(?:resentation|resentative|s)?\b/i,
    /\b(?:represent(?:ation|ative|ing)?)\s+(?:me|us|the (?:tenant|landlord|buyer|seller))\b/i,
    /\bLOIs?\b/,
    /\bletters? of intent\b/i,
    /\bnegotiat(?:e|es|ed|ing|ion|ions)\b/i,
    /\bdeal execution\b/i,
    /\b(?:sign|close|execute)\s+(?:the |a |this )?(?:lease|deal)\b/i,
  ] },
  { id: 'colocation_procurement', rx: [
    /\b(?:RFPs?|RFQs?|RFIs?)\b/,
    /\brequests? for (?:proposals?|quotes?|information)\b/i,
    /\bprocure(?:ment|s|d)?\b[^.?!]{0,60}\b(?:colo(?:cation)?|data ?cent(?:er|re) space|capacity)\b/i,
    /\b(?:colo(?:cation)?|data ?cent(?:er|re) space)\b[^.?!]{0,60}\bprocure(?:ment|s|d)?\b/i,
    /\bbid(?:ding)? (?:out|process)\b/i,
  ] },
  { id: 'lease_comps_research', rx: [
    /\b(?:lease|leasing)\s+(?:comps?|comparables?|rates?|rents?|pricing|prices?)\b/i,
    /\b(?:comps?|comparables)\b/i,
    /\b(?:asking|effective|wholesale|retail)\s+(?:rents?|rates?|pricing)\b/i,
    /\b(?:colo(?:cation)?|rental)\s+(?:rents?|rates?|pricing|prices?)\b/i,
    /\bvacancy\b/i,
    /\babsorption\b/i,
    /\b(?:price|rent|\$)\s*(?:per|\/)\s*kw\b/i,
  ] },
  { id: 'research_reports', rx: [
    /\banalyst(?:s|['’]s)?\b/i,
    /\bresearch\s+(?:reports?|subscriptions?|notes?|firms?|houses?|providers?)\b/i,
    /\b(?:market|industry)\s+reports?\b/i,
    /\bsubscri(?:be|ption|ptions)\b[^.?!]{0,40}\b(?:research|reports?|analytics)\b/i,
    /\b(?:research|reports?|analytics)\b[^.?!]{0,40}\bsubscri(?:be|ption|ptions)\b/i,
  ] },
  { id: 'news_editorial', rx: [
    /\bnews\b/i,
    /\beditorial\b/i,
    /\bjournalis(?:m|ts?)\b/i,
    /\bpress coverage\b/i,
    /\btrade (?:press|media)\b/i,
    /\bheadlines?\b/i,
  ] },
  // ── specialist lanes (owner 2026-12-01): kinds of data DC Hub does not hold, routed to link-out rows of the
  // registry. Each pattern pairs the thing asked for with what makes it that lane (a time range, a point, a
  // European place, a street address), so a plain DCPI, market or power question trips none of them.
  { id: 'historical_grid_queue_data', rx: [
    new RegExp(`\\bhistor(?:y|ical|ic)\\b[^.?!]{0,60}\\b(?:${GRID_WORDS})\\b`, 'i'),
    new RegExp(`\\b(?:${GRID_WORDS})\\b[^.?!]{0,60}\\bhistor(?:y|ical|ic)\\b`, 'i'),
    new RegExp(`\\b(?:${GRID_WORDS})\\b[^.?!]{0,80}${TIME_RANGE}`, 'i'),
    new RegExp(`${TIME_RANGE}[^.?!]{0,80}\\b(?:${GRID_WORDS})\\b`, 'i'),
  ] },
  { id: 'energy_infrastructure_near_point', rx: [
    new RegExp(`\\b(?:${ENERGY_ASSETS})\\b[^.?!]{0,40}\\b(?:near|nearby|around|within|close to|next to|surrounding)\\b`, 'i'),
    new RegExp(`\\b(?:near|nearby|around|close to|next to|surrounding)\\b[^.?!]{0,40}\\b(?:${ENERGY_ASSETS})\\b`, 'i'),
  ] },
  { id: 'europe_grid_connection_power', rx: [
    new RegExp(`\\b(?:${EU_GRID_TERMS})\\b[^.?!]{0,80}\\b(?:${EUROPE_WORDS})\\b`, 'i'),
    new RegExp(`\\b(?:${EUROPE_WORDS})\\b[^.?!]{0,80}\\b(?:${EU_GRID_TERMS})\\b`, 'i'),
  ] },
  { id: 'europe_cadastral_zoning', rx: [
    new RegExp(`\\b(?:${LAND_WORDS})\\b[^.?!]{0,80}\\b(?:${EUROPE_WORDS})\\b`, 'i'),
    new RegExp(`\\b(?:${EUROPE_WORDS})\\b[^.?!]{0,80}\\b(?:${LAND_WORDS})\\b`, 'i'),
  ] },
  { id: 'us_address_zoning_permits', not: [EUROPE_RX], rx: [
    US_ADDRESS_ZONING,
    US_PARCEL_ZONING,
  ] },
  { id: 'site_hazard_depth', rx: [
    /\bflood ?(?:zones?|maps?|plains?|hazards?|depths?)\b/i,
    /\bFEMA flood\b/i,
    /\bwildfires?\b/i,
    /\b(?:water|climate|natural)[- ]hazards?\b/i,
    /\b(?:groundwater|stream ?flow|stream ?gages?|stream ?gauges?)\b/i,
  ] },
  { id: 'dark_fiber_broadband', rx: [
    /\bdark[- ]fib(?:er|re)\b/i,
    /\bbroadband\s+(?:availability|coverage|providers?|access|speeds?)\b/i,
    /\b(?:availability|coverage) of broadband\b/i,
  ] },
]);

/** Need ids an intent asks for, in NEED_RULES order. [] for most intents. Pure. */
export function classifyNeeds(intent) {
  const text = String(intent == null ? '' : intent).slice(0, 2000);
  if (!text.trim()) return [];
  const out = [];
  for (const rule of NEED_RULES) {
    if (rule.not && rule.not.some((rx) => rx.test(text))) continue;   // e.g. a US-address lane never fires for a European place
    if (rule.rx.some((rx) => rx.test(text))) out.push(rule.id);
  }
  return out;
}

// ── one mention per organisation ───────────────────────────────────────────
// Three owner-agreed next steps (the lib/*-hint.mjs files behind parcel_next_step, wildfire_next_step and
// parcel_zoning_next_step) name an organisation that is also tagged on one specialist lane. When route_back already named that lane for
// the plan, server.mjs drops the matching next step, so the same organisation is not named twice.
// Keys are the response fields of those next steps; values are need ids.
export const HINT_NEED_IDS = Object.freeze({
  parcel_next_step: 'europe_cadastral_zoning',
  wildfire_next_step: 'site_hazard_depth',
  parcel_zoning_next_step: 'us_address_zoning_permits',
});

/**
 * True when a buildRouteBack result named need `id` AND listed the next step's organisation among that entry's
 * owners (owners are capped, so a lane can be named without a given organisation). `field` is the next step's
 * response field; its `name` is the organisation's Works with name. Pure.
 */
export function routeBackNamesNeed(rb, id, field) {
  try {
    if (!rb || !Array.isArray(rb.need_ids) || !Array.isArray(rb.entries) || typeof id !== 'string') return false;
    const i = rb.need_ids.indexOf(id);
    if (i < 0 || !rb.entries[i] || !Array.isArray(rb.entries[i].owned_by)) return false;
    const who = field && typeof field === 'object' ? field.name : null;
    return typeof who === 'string' && rb.entries[i].owned_by.includes(who);
  } catch { return false; }
}

// ── the strings an agent sees must keep the house rules ────────────────────
const BANNED = [
  /\b(?:must|shall|always|never|required to)\b/i,                                       // directives
  /\b(?:only|first|largest|best|deepest|unique|leading|top|premier|#1)\b/i,             // superlatives
  /\b(?:partner|partners|partnered|partnership|partnerships|pilot|pilots|agreement|agreements|endorse[sd]?|endorsement|official|officially|exclusive|preferred|sponsor\w*|certified|authorized|affiliat\w*|alliance|integration)\b/i,
  /[$€£%]|\d/,                                                                          // prices and figures
  /[←-⯿☀-➿️\u{1F000}-\u{1FAFF}]/u,                             // emoji and symbols
];
export function violatesRouteBackRules(s) {
  const t = String(s == null ? '' : s);
  return BANNED.some((rx) => rx.test(t));
}

// ── links: the registry's own url, validated, with the D2 tag appended once ──
export const ORG_LINK_UTM = Object.freeze({ utm_source: 'dchub.cloud', utm_medium: 'agent' });
const DCHUB_HOST_RX = /(?:^|\.)dchub\.cloud$/i;

/**
 * A registry `url` -> the link an agent sees, or null. Pure. Accepted only when it is an https URL with
 * a real host, no credentials, no query (the registry contract), and not on dchub.cloud. The utm pair is
 * set here, so it appears exactly once.
 */
export function orgLink(raw) {
  try {
    if (typeof raw !== 'string') return null;
    const v = raw.trim();
    if (!v || v.length > 300 || /\s/.test(v) || v.includes('?')) return null;
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.username || u.password || u.search) return null;
    const host = u.hostname.toLowerCase();
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[')) return null;   // a name, not an address
    if (DCHUB_HOST_RX.test(host.replace(/\.$/, ''))) return null;                              // never DC Hub itself
    for (const [k, val] of Object.entries(ORG_LINK_UTM)) u.searchParams.set(k, val);
    return u.toString();
  } catch { return null; }
}

/** Alphabetical by name, case- and accent-insensitive; stable for equal names. Pure. */
export function byName(a, b) {
  return String(a && a.name).localeCompare(String(b && b.name), 'en', { sensitivity: 'base' });
}

/** Registry owners of one need: alphabetical, then capped. Pure. */
export function ownersFor(registry, id, cap = ROUTE_BACK_MAX_OWNERS) {
  if (!registry || !Array.isArray(registry.partners)) return [];
  return registry.partners.filter((p) => p.needs.includes(id)).slice().sort(byName).slice(0, cap);
}

const plain = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const stripEnd = (s) => plain(s).replace(/[.;:\s]+$/, '');
const isStr = (s) => typeof s === 'string' && s.trim().length >= 3 && s.length <= 400;

/** Registry document (the keyless twin) -> {labels:Map(id->label), partners:[...]} or null. Pure. */
export function parseRegistry(doc) {
  try {
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.partners) || !Array.isArray(doc.needs)) return null;
    const labels = new Map();
    for (const n of doc.needs) {
      if (n && isStr(n.id) && isStr(n.label)) labels.set(n.id, plain(n.label));
    }
    if (!labels.size) return null;
    const partners = [];
    for (const p of doc.partners) {
      if (!p || !isStr(p.name) || !isStr(p.route_back) || !Array.isArray(p.needs)) continue;
      partners.push({
        name: plain(p.name),
        route: plain(p.route_back),
        supplies: isStr(p.dchub_supplies) ? plain(p.dchub_supplies) : null,
        needs: p.needs.filter((x) => typeof x === 'string'),
        link: orgLink(p.url),
      });
    }
    return partners.length ? { labels, partners } : null;
  } catch { return null; }
}

/**
 * The route_back block for an intent: { entries, sentence, need_ids } or null.
 * entries[] = { need, owned_by[], where, note, links? }. Pure; the registry is passed in.
 * owned_by and the route lines are in alphabetical order of organisation name.
 * One sentence per entry (at most three), each in the form
 *   For <need>, DC Hub does not hold that; <registry route line>[; <next route line>].
 */
export function buildRouteBack(intent, registry) {
  try {
    if (!registry || !registry.labels || !Array.isArray(registry.partners)) return null;
    const ids = classifyNeeds(intent);
    if (!ids.length) return null;
    const entries = [];
    const sentences = [];
    const used = [];
    for (const id of ids) {
      const label = registry.labels.get(id);
      if (!label) continue;
      const owners = ownersFor(registry, id);
      if (!owners.length) continue;
      const routes = [...new Set(owners.map((o) => stripEnd(o.route)))];
      const supplies = owners.map((o) => o.supplies).find(Boolean) || null;
      const links = owners.filter((o) => o.link).map((o) => ({ name: o.name, url: o.link }));
      const entry = {
        need: label,
        owned_by: owners.map((o) => o.name),
        where: ROUTE_BACK_WHERE,
        ...(supplies ? { note: stripEnd(supplies) + '.' } : {}),
        ...(links.length ? { links } : {}),
      };
      const sentence = `For ${label}, DC Hub does not hold that; ${routes.join('; ')}.`;
      // `where` is the fixed constant above (its path names the page) and each link url was validated by
      // orgLink (a URL is not prose: digits and path words are fine there); everything else came from the
      // registry and is checked. The link names are the owned_by names, checked through owned_by.
      const { where: _w, links: _l, ...fromRegistry } = entry;
      if (violatesRouteBackRules(JSON.stringify(fromRegistry)) || violatesRouteBackRules(sentence)) continue;
      entries.push(entry);
      sentences.push(sentence);
      used.push(id);
      if (entries.length >= ROUTE_BACK_MAX_ENTRIES) break;
    }
    if (!entries.length) return null;
    return { entries, sentence: sentences.join(' '), need_ids: used };
  } catch { return null; }
}

// ── the registry cache: filled in the background, read from memory ─────────
export const ROUTE_BACK_TTL_MS = 15 * 60 * 1000;
export const ROUTE_BACK_RETRY_MS = 60 * 1000;
export const ROUTE_BACK_MAX_STALE_MS = 24 * 60 * 60 * 1000;
export const ROUTE_BACK_TIMEOUT_MS = 8000;

/**
 * fetchTwin() resolves to the twin's parsed JSON body (or {http_status, body}); it is called only by
 * refresh(), never by get(). A serving process calls arm(); an unarmed cache never fetches, so every
 * test that imports the server stays off the network.
 */
export function createRouteBackRegistry({
  fetchTwin, now = () => Date.now(), ttlMs = ROUTE_BACK_TTL_MS, retryMs = ROUTE_BACK_RETRY_MS,
  maxStaleMs = ROUTE_BACK_MAX_STALE_MS, timeoutMs = ROUTE_BACK_TIMEOUT_MS,
  enabled = () => routeBackEnabled(),
} = {}) {
  let value = null;
  let okAt = 0;
  let triedAt = 0;
  let inflight = null;
  let armed = false;
  let fetches = 0;

  function refresh() {
    try { if (!enabled() || typeof fetchTwin !== 'function') return Promise.resolve(null); } catch { return Promise.resolve(null); }
    if (inflight) return inflight;
    fetches += 1;
    triedAt = now();
    let timer = null;
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
      if (timer && typeof timer.unref === 'function') timer.unref();
    });
    let call;
    try { call = Promise.resolve(fetchTwin()); } catch (e) { call = Promise.reject(e); }
    const p = Promise.race([call.then((response) => ({ response }), (error) => ({ error })), timedOut])
      .then((o) => {
        clearTimeout(timer);
        if (inflight !== p) return value;
        const r = o && o.response;
        const doc = r && typeof r === 'object' && 'http_status' in r ? (r.http_status === 200 ? r.body : null) : r;
        const reg = parseRegistry(doc);
        if (reg) { value = reg; okAt = now(); }       // a failed refresh keeps the last good copy until maxStaleMs
        return value;
      })
      .catch(() => { clearTimeout(timer); return value; })
      .finally(() => { if (inflight === p) inflight = null; });
    inflight = p;
    return p;
  }

  /** Synchronous, never waits. The cached registry or null; kicks a background refresh when due. */
  function get() {
    try { if (!enabled()) return null; } catch { return null; }
    const t = now();
    if (armed && !inflight && (!value ? t - triedAt >= retryMs || triedAt === 0 : t - okAt >= ttlMs && t - triedAt >= retryMs)) {
      refresh();
    }
    if (value && t - okAt > maxStaleMs) return null;
    return value;
  }

  return {
    get, refresh,
    arm() { armed = true; },
    /** Test and warm-up hook: install a registry document directly. */
    load(doc) { const reg = parseRegistry(doc); if (reg) { value = reg; okAt = now(); } return !!reg; },
    reset() { value = null; okAt = 0; triedAt = 0; inflight = null; armed = false; fetches = 0; },
    stats() { return { armed, fetches, has_value: !!value, age_ms: value ? now() - okAt : null }; },
  };
}
