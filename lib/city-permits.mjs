// city-permits.mjs: execute_plan's optional "recent permits" section (owner yes 2026-12-12, Grok note item 7).
//
// WHAT. When a plan is about a city whose open-data portal DC Hub reads, the answer may carry recent building permits
// whose own description mentions a data center: permit number, issue date, status, address, the contractor the city
// lists, and the city dataset each row came from. Rows are read from dchub-backend GET /api/v1/permits/cities.
//
// RULES
//   * Optional. No match, no rows, a cold cache or an unreadable backend: no section, no sentence, no wait.
//   * A permit is not a project record. The declared value is dollars, never MW, and no size is inferred.
//   * Only the covered cities, matched on the city itself. A suburb or metro is not "covered": Evanston is not
//     Chicago, and Montgomery County or Cambridge count only when Maryland or Massachusetts is named with them.
//   * Every row keeps its source dataset link and its issue date ("as of"). A row without either is dropped here too.
//   * No network on the call path: a serving process refreshes the copy in the background (as lib/route-back.mjs does).
// DCHUB_PLAN_CITY_PERMITS=1 turns it on. Default OFF.

export const CITY_PERMITS_PATH = '/api/v1/permits/cities';
export const CITY_PERMITS_TIMEOUT_MS = 4000;
export const CITY_PERMITS_MAX_ROWS = 5;
const TTL_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;

export const cityPermitsOn = (env = process.env) => /^(1|true|yes|on)$/i.test(String(env.DCHUB_PLAN_CITY_PERMITS || '').trim());

// id: [label, the question's own words, market slugs that are the city itself]
const CITIES = {
  chicago: ['Chicago', /\bchicago\b/i, ['chicago']],
  nyc: ['New York City', /\b(?:new york city|nyc|manhattan|brooklyn|the bronx|staten island)\b/i, ['new-york-city', 'nyc']],
  los_angeles: ['Los Angeles', /\blos angeles\b/i, ['los-angeles']],
  san_francisco: ['San Francisco', /\bsan francisco\b(?! bay)/i, ['san-francisco']],
  seattle: ['Seattle', /\bseattle\b/i, ['seattle']],
  austin: ['Austin', /\baustin\b/i, ['austin']],
  cincinnati: ['Cincinnati', /\bcincinnati\b/i, ['cincinnati']],
  new_orleans: ['New Orleans', /\bnew orleans\b/i, ['new-orleans']],
  baton_rouge: ['Baton Rouge', /\bbaton rouge\b/i, ['baton-rouge']],
  montgomery_county_md: ['Montgomery County, MD', /\bmontgomery county,?\s+(?:md|maryland)\b/i, []],
  cambridge_ma: ['Cambridge, MA', /\bcambridge,?\s+(?:ma|mass|massachusetts)\b/i, []],
};
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const httpsUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : null; } catch { return null; } };

/** A question about what is being built, planned or permitted, or a market outlook. A power or fiber read gets no permits. */
export function cityPermitsAsked(intent, intentClass = '') {
  return intentClass === 'market_outlook' || intentClass === 'dc_capacity'
    || /\b(?:projects?|pipeline|permits?|construct\w*|being built|who is building|planned|announced|developments?)\b/i.test(String(intent || ''));
}

/** The one covered city a question or its bound market is about, or null (none, or more than one). */
export function coveredCity(intent, slugs = []) {
  const t = String(intent || '');
  const byText = Object.keys(CITIES).filter((id) => CITIES[id][1].test(t));
  if (byText.length) return byText.length === 1 ? byText[0] : null;
  const want = new Set((Array.isArray(slugs) ? slugs : [slugs]).map((s) => String(s || '').toLowerCase()).filter(Boolean));
  if (want.size !== 1) return null;
  return Object.keys(CITIES).find((id) => CITIES[id][2].some((s) => want.has(s))) || null;
}

/** The section for one city from the backend's body, or null. { title, city, as_of, rows, note }. Pure. */
export function cityPermitsSection(body, cityId) {
  try {
    if (!isObj(body) || !Array.isArray(body.permits) || !CITIES[cityId]) return null;
    const label = CITIES[cityId][0];
    const rows = body.permits.filter((r) => isObj(r) && r.city_id === cityId && one(r.permit_number) && isDay(r.issue_date) && httpsUrl(r.source_dataset))
      .sort((a, b) => b.issue_date.localeCompare(a.issue_date)).slice(0, CITY_PERMITS_MAX_ROWS)
      .map((r) => ({ permit_number: one(r.permit_number), as_of: r.issue_date, as_of_basis: 'permit issue date',
        ...(one(r.status) ? { status: one(r.status) } : {}), ...(one(r.permit_type) ? { permit_type: one(r.permit_type) } : {}),
        ...(one(r.description) ? { description: one(r.description).slice(0, 300) } : {}),
        ...(typeof r.declared_value_usd === 'number' && r.declared_value_usd > 0 ? { declared_value_usd: r.declared_value_usd } : {}),
        ...(one(r.address) ? { address: one(r.address) } : {}), ...(one(r.contractor_name) ? { contractor: one(r.contractor_name) } : {}),
        source_dataset: httpsUrl(r.source_dataset) }));
    if (!rows.length) return null;
    return { title: `Recent permits mentioning data centers, from ${label} open data`, city: label, as_of: rows[0].as_of, rows,
      note: 'Building permits whose description mentions a data center. A permit is not a confirmed project, and the declared value is in dollars, not a power size.' };
  } catch (_e) { return null; }
}

/** One sentence for answer_guide; '' when there is no section. */
export function cityPermitsSentence(s) {
  if (!isObj(s) || !Array.isArray(s.rows) || !s.rows.length) return '';
  const r = s.rows[0];
  return `PERMITS: ${s.title}: ${s.rows.length} shown, newest permit ${r.permit_number}${r.address ? ` at ${r.address}` : ''}, as of ${r.as_of} (${r.source_dataset}). Not a confirmed project and no power size.`;
}

/** A background copy of the backend list. get() never waits and returns null when cold, off or older than a day. */
export function createCityPermitsCache({ fetchRows, now = () => Date.now(), enabled = () => cityPermitsOn() } = {}) {
  let value = null; let okAt = 0; let triedAt = -Infinity; let inflight = null; let armed = false;
  function refresh() {
    if (!enabled() || typeof fetchRows !== 'function') return Promise.resolve(null);
    if (inflight) return inflight;
    triedAt = now();
    inflight = Promise.resolve().then(fetchRows).then((r) => {
      const doc = isObj(r) && 'http_status' in r ? (r.http_status === 200 ? r.body : null) : r;
      if (isObj(doc) && Array.isArray(doc.permits)) { value = doc; okAt = now(); }
      return value;
    }).catch(() => value).finally(() => { inflight = null; });
    return inflight;
  }
  return {
    arm() { armed = true; }, refresh,
    get() {
      if (!enabled()) return null;
      const t = now();
      if (armed && !inflight && t - triedAt >= RETRY_MS && (!value || t - okAt >= TTL_MS)) refresh();
      return value && t - okAt < MAX_STALE_MS ? value : null;
    },
  };
}
