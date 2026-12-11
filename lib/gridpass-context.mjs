// gridpass-context.mjs — published substation headroom near a site, from GridPass, as CONTEXT in execute_plan
// (owner approved 2026-12-10, "GridPass: go ahead"; brain proposal approved as is).
//
// GridPass (https://gridpass.co) runs a keyless public MCP server whose grid_* tools return network operators'
// own published capacity figures (substation headroom maps, utility hosting capacity), each with the source
// document, sheet and cell. DC Hub reads it server-side, without any user key, and adds at most a few rows to a
// plan answer for a site in Great Britain, Europe, Japan or Australia. For a US site DC Hub's own ISO feeds stay
// primary: GridPass rows are added only as a labelled cross-check beside a DC Hub grid or queue read that ran.
//
// Terms (https://gridpass.co/terms, read 2026-12-10): no account; automated use must stay within the shared rate
// limit; operator data keeps its original licence, named with each result, and reuse keeps that attribution.
// So every row carries the operator, the dataset, the licence (as GridPass states it; owner 2026-12-10: rows whose licence is "unverified" are dropped; "unverified" means the
// operator states none), the operator's original document link, the GridPass link and its own as-of date.
//
// Rules (spec):
//   1. Read-only tools only, enforced by GRIDPASS_ALLOWED_TOOLS in callGridpass(): anything else throws before
//      the transport is touched. request_free_site_review / prepare_site_review (which contact GridPass or an
//      operator), the design / simulate / flexibility tools and grid_prepare_connection_brief are never called.
//   2. grid_search_assets needs direction demand_import or generation_export.
//   3. Results are cached 24 h (coverage once a day, search per rounded point). HTTP 429 sets a backoff (honours
//      Retry-After, else 60 s doubling to 15 min) during which no call is made. Short timeouts; any failure means
//      the context is skipped and the answer is exactly what it would have been.
//   4. Rows are built from a whitelist of fields, so GridPass's flexibility and cost outputs never pass through
//      as DC Hub figures.
//
// Flag: DCHUB_GRIDPASS_CONTEXT, default OFF (on only for 1 / true / yes / on). Off, server.mjs never awaits this
// module and the answer is byte-identical (test/gridpass-context-1210.test.mjs).

export const GRIDPASS_MCP_URL = 'https://gridpass.co/api/mcp';
export const GRIDPASS_SITE_URL = 'https://gridpass.co/agents/';
export const GRIDPASS_TERMS_URL = 'https://gridpass.co/terms';
export const GRIDPASS_CLIENT_NAME = 'dchub';
export const GRIDPASS_NAME = 'GridPass';

export const GRIDPASS_ALLOWED_TOOLS = Object.freeze(new Set([
  'grid_get_coverage', 'grid_search_assets', 'grid_get_asset', 'grid_get_capacity_history', 'grid_get_source',
]));
export const GRIDPASS_SEARCH_DIRECTIONS = Object.freeze(new Set(['demand_import', 'generation_export']));

export const GRIDPASS_CACHE_TTL_MS = 24 * 3600 * 1000;
export const GRIDPASS_CALL_TIMEOUT_MS = 2500;
export const GRIDPASS_TOTAL_BUDGET_MS = 4000;
const CACHE_MAX = 500;
const BACKOFF_MIN_MS = 60 * 1000;
const BACKOFF_MAX_MS = 15 * 60 * 1000;
const SEARCH_RADIUS_KM = 25;
const ROW_LIMIT = 5;
const SENTENCE_ROWS = 3;

// Europe (EU-27 plus GB, NO, CH), Japan, Australia: where GridPass is context. US: cross-check only.
export const GRIDPASS_CONTEXT_COUNTRIES = Object.freeze(new Set([
  'GB', 'JP', 'AU', 'NO', 'CH',
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU',
  'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]));

// DC Hub's own US grid / queue reads. A US cross-check rides only beside one of these that returned data.
export const US_GRID_READ_TOOLS = Object.freeze(new Set([
  'get_interconnection_queue', 'get_refined_queue', 'get_grid_intelligence', 'get_hosting_capacity',
  'get_power_availability_timeline', 'get_grid_data',
]));

export function gridpassContextEnabled(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env.DCHUB_GRIDPASS_CONTEXT) ?? '').trim());
}

// ---------------------------------------------------------------------------------------------------------------
// Client. The transport is fetch-shaped and injectable (tests never reach the network).
const _defaultFetch = (...a) => globalThis.fetch(...a);
let _fetch = _defaultFetch;
const _cache = new Map();          // key -> { at, value }
let _backoffUntil = 0;
let _backoffMs = 0;
let _rpcId = 1;

/** Tests only: swap the transport (null restores fetch). */
export function _setGridpassTransport(fn) { _fetch = typeof fn === 'function' ? fn : _defaultFetch; }
/** Tests only: clear the cache and the 429 backoff. */
export function _resetGridpassState() { _cache.clear(); _backoffUntil = 0; _backoffMs = 0; }
export function _gridpassBackoffUntil() { return _backoffUntil; }

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const finite = (v) => v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v));

function stableKey(tool, args) {
  const sort = (v) => (Array.isArray(v) ? v.map(sort)
    : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);
  return tool + ' ' + JSON.stringify(sort(args || {}));
}

function retryAfterMs(h) {
  try {
    const v = h && typeof h.get === 'function' ? h.get('retry-after') : null;
    if (!v) return 0;
    if (/^\d+$/.test(String(v).trim())) return Number(v) * 1000;
    const t = Date.parse(v);
    return Number.isFinite(t) ? Math.max(0, t - Date.now()) : 0;
  } catch { return 0; }
}

// A streamable-HTTP reply is either one JSON object or an SSE stream whose data lines carry it.
function parseRpc(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (t.startsWith('{')) { try { return JSON.parse(t); } catch { return null; } }
  const data = t.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean);
  for (let i = data.length - 1; i >= 0; i--) { try { const m = JSON.parse(data[i]); if (isObj(m) && ('result' in m || 'error' in m)) return m; } catch { /* next */ } }
  return null;
}

/**
 * One GridPass tool call. Returns the result's structured content, or null on any failure (timeout, HTTP error,
 * 429, tool error, unparseable body) or while a 429 backoff runs. Throws only for a tool that is not on the
 * read-only allowlist or a search without a valid direction: a programming error, never a network one.
 */
export async function callGridpass(tool, args = {}, { now = Date.now(), timeoutMs = GRIDPASS_CALL_TIMEOUT_MS } = {}) {
  if (!GRIDPASS_ALLOWED_TOOLS.has(tool)) throw new Error(`gridpass: tool not on the read-only allowlist: ${tool}`);
  if (tool === 'grid_search_assets' && !GRIDPASS_SEARCH_DIRECTIONS.has(args && args.direction)) {
    throw new Error('gridpass: grid_search_assets needs direction demand_import or generation_export');
  }
  const key = stableKey(tool, args);
  const hit = _cache.get(key);
  if (hit && now - hit.at < GRIDPASS_CACHE_TTL_MS) return hit.value;
  if (now < _backoffUntil) return null;
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const res = await _fetch(GRIDPASS_MCP_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
        'user-agent': GRIDPASS_CLIENT_NAME, 'mcp-protocol-version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: _rpcId++, method: 'tools/call',
        params: { name: tool, arguments: args || {} } }),
      ...(ac ? { signal: ac.signal } : {}),
    });
    if (!res) return null;
    if (res.status === 429) {
      _backoffMs = Math.min(BACKOFF_MAX_MS, Math.max(retryAfterMs(res.headers), _backoffMs ? _backoffMs * 2 : BACKOFF_MIN_MS));
      _backoffUntil = now + _backoffMs;
      return null;
    }
    if (!res.ok) return null;
    const msg = parseRpc(await res.text());
    const r = msg && isObj(msg.result) ? msg.result : null;
    if (!r || r.isError === true) return null;
    let sc = isObj(r.structuredContent) ? r.structuredContent : null;
    if (!sc && Array.isArray(r.content)) {
      for (const b of r.content) { if (b && b.type === 'text') { try { const o = JSON.parse(b.text); if (isObj(o)) { sc = o; break; } } catch { /* prose */ } } }
    }
    if (!sc) return null;
    _backoffMs = 0;
    if (_cache.size >= CACHE_MAX) _cache.delete(_cache.keys().next().value);
    _cache.set(key, { at: now, value: sc });
    return sc;
  } catch { return null; } finally { if (timer) clearTimeout(timer); }
}

// ---------------------------------------------------------------------------------------------------------------
// Where the plan is. Pure.
const PROVINCE_COUNTRY = Object.freeze({ UK: 'GB', QL: 'AU', WA: 'AU', NSW: 'AU', VIC: 'AU', GP: 'ZA' });
const US_GRID_LABELS = new Set(['ERCOT', 'PJM', 'NYISO', 'MISO', 'SPP', 'CAISO', 'ISONE', 'ISO-NE', 'WECC', 'SERC',
  'SOCO', 'FRCC', 'TVA', 'AK', 'HECO', 'GPA', 'PREPA', 'WAPA', 'BPA']);
const pointOf = (o) => (isObj(o) && finite(o.lat ?? o.latitude) && finite(o.lon ?? o.lng ?? o.longitude)
  ? { lat: Number(o.lat ?? o.latitude), lon: Number(o.lon ?? o.lng ?? o.longitude) } : null);
const inContiguousUs = (p) => p.lat >= 24 && p.lat <= 50 && p.lon >= -125 && p.lon <= -66;

/**
 * { point, country, us } or null. point: signals.coords, else a resolved geocode, else a point an executed step
 * ran at. country: the scoped country, else a non-US market's country, else 'US' when the planner bound a US
 * state / ISO or the point is in the contiguous US.
 */
export function gridpassPlace({ signals, geographyScope, geocoded, executed } = {}) {
  try {
    const s = isObj(signals) ? signals : {};
    let point = pointOf(s.coords);
    if (!point && Array.isArray(geocoded)) {
      for (const g of geocoded) { if (isObj(g) && g.resolved !== false) { point = pointOf(g); if (point) break; } }
    }
    if (!point && Array.isArray(executed)) {
      for (const e of executed) { if (isObj(e) && e.status === 'executed') { point = pointOf(e.args); if (point) break; } }
    }
    let country = null;
    if (isObj(geographyScope) && Array.isArray(geographyScope.countries)) {
      const c = geographyScope.countries.find((x) => isObj(x) && str(x.country));
      if (c) country = c.country.trim().toUpperCase();
    }
    const o = isObj(s.__outlook) ? s.__outlook : null;
    if (!country && o && str(o.iso) && !US_GRID_LABELS.has(o.iso.toUpperCase()) && str(o.state)) {
      const st = o.state.trim().toUpperCase();
      country = PROVINCE_COUNTRY[st] || (/^[A-Z]{2}$/.test(st) ? st : null);
    }
    const usBound = !!(str(s.state) || str(s.stateFromPlace) || str(s.iso) || str(s.isoFromPlace)
      || (o && str(o.iso) && US_GRID_LABELS.has(o.iso.toUpperCase())));
    if (!country && (usBound || (point && inContiguousUs(point)))) country = 'US';
    if (!point && !country) return null;
    return { point, country, us: country === 'US' };
  } catch { return null; }
}

function hasUsGridRead(executed) {
  return Array.isArray(executed) && executed.some((e) => isObj(e) && e.status === 'executed' && US_GRID_READ_TOOLS.has(e.tool));
}

// ---------------------------------------------------------------------------------------------------------------
// Rows. Built from a whitelist: nothing else in a GridPass result (flexibility, cost or design outputs) passes.
// Owner 2026-12-10: show only sources whose operator states a licence. GridPass marks the rest "unverified"
// (45 of 53 sources in the 12-10 London search); those rows are dropped, not labelled.
const UNSTATED_LICENCE = /^(?:unverified|unknown|none|not[ _-]?stated|n\/?a|unlicen[cs]ed)$/i;
export function licenceStated(l) {
  const v = str(l);
  return !!v && !UNSTATED_LICENCE.test(v.trim());
}
function licenceLabel(l) {
  return licenceStated(l) ? str(l) : null;
}

export function gridpassRow(r, { attributionBySource, coverageBySource, generatedAt, releaseId } = {}) {
  try {
    if (!isObj(r) || !isObj(r.evidence)) return null;
    const ev = r.evidence;
    const sourceId = str(ev.source_id);
    const attr = sourceId && attributionBySource ? attributionBySource.get(sourceId) : null;
    const operator = str(r.operator);
    // No operator, dataset or licence statement: the figure cannot be attributed, so it is not shown.
    // Owner 2026-12-10: no stated licence (GridPass "unverified"), no row.
    if (!operator || !sourceId || !attr || !licenceStated(attr.licence)) return null;
    if (ev.value_state !== 'published' || (!str(ev.value_display) && !str(ev.value_decimal))) return null;
    const cov = coverageBySource ? coverageBySource.get(sourceId) : null;
    const pub = str(ev.operator_published_date) || (cov && str(cov.document_date)) || null;
    const loc = isObj(r.location) ? r.location : null;
    return {
      name: str(r.name), kind: str(r.kind), asset_id: str(r.asset_id),
      ...(finite(r.distance_km) ? { distance_km: Number(r.distance_km) } : {}),
      ...(loc && finite(loc.lat) && finite(loc.lon) ? { location: { lat: Number(loc.lat), lon: Number(loc.lon), approximate: loc.approximate === true } } : {}),
      metric: str(ev.metric), direction: str(ev.direction),
      value: str(ev.value_display) || str(ev.value_decimal), unit: str(ev.unit),
      capacity_basis: str(ev.capacity_basis), season: str(ev.season), target_year: finite(ev.target_year) ? Number(ev.target_year) : null,
      upstream_constraint: str(ev.upstream_constraint),
      operator, operator_id: str(r.operator_id),
      dataset: sourceId, dataset_kind: (cov && str(cov.dataset_kind)) || null,
      licence: licenceLabel(attr.licence), licence_url: str(attr.licence_url),
      attribution: str(attr.text), operator_source_url: str(attr.original_url),
      source_cell: isObj(ev.locator) ? { sheet: str(ev.locator.sheet), cell: str(ev.locator.cell) } : null,
      as_of: pub || str(generatedAt), as_of_basis: pub ? 'operator_published_date' : 'gridpass_generated_at',
      retrieved_at: str(generatedAt),
      via: GRIDPASS_NAME, gridpass_url: GRIDPASS_SITE_URL,
      gridpass_ref: { release_id: str(releaseId), source_id: sourceId, asset_id: str(r.asset_id), observation_id: str(ev.observation_id) },
    };
  } catch { return null; }
}

const day = (v) => (str(v) ? String(v).slice(0, 10) : null);
function rowClause(x) {
  const what = `${x.value} ${x.unit || ''}`.trim() + (x.direction === 'generation_export'
    ? ` generation-export ${x.metric || 'headroom'} (for generators, not load)` : ` demand ${x.metric || 'headroom'}`);
  const at = x.distance_km !== undefined ? `, ${x.distance_km} km` : '';
  return `${x.name || x.asset_id}${at}: ${what} (${x.operator}; dataset ${x.dataset}; licence ${x.licence}; as of ${day(x.as_of)})`;
}

export function gridpassSentence(field) {
  if (!isObj(field) || !Array.isArray(field.rows) || !field.rows.length) return null;
  const rows = field.rows.slice(0, SENTENCE_ROWS).map(rowClause).join('; ');
  const where = field.scope === 'country' ? `in ${field.country} (country-wide, highest published, not tied to a site)` : 'near this site';
  const lead = field.role === 'cross_check'
    ? `GRID CROSS-CHECK (GridPass, not DC Hub data; DC Hub's ISO feeds above stay primary) — utility-published capacity ${where}: `
    : `GRID CONTEXT (GridPass, not DC Hub data) — operator-published substation capacity ${where}: `;
  return lead + rows + `. Figures as each operator published them, via GridPass (${GRIDPASS_SITE_URL}); keep the operator attribution. `
    + 'Forecast headroom is not available capacity, an offer or an approval; only the operator can make a connection offer.';
}

/**
 * The GridPass context for a finished plan, or null: { sentence, field }. Never throws; every failure is null.
 * Inputs are what server.mjs already holds after the plan ran. deps.call is for tests (defaults to callGridpass).
 */
export async function gridpassContext({ signals, geographyScope, geocoded, executed, env, now, budgetMs } = {}, deps = {}) {
  try {
    if (!gridpassContextEnabled(env)) return null;
    const place = gridpassPlace({ signals, geographyScope, geocoded, executed });
    if (!place) return null;
    if (place.us) {
      if (!place.point || !hasUsGridRead(executed)) return null;     // cross-check: a point, beside DC Hub's own read
    } else if (place.country && !GRIDPASS_CONTEXT_COUNTRIES.has(place.country)) {
      return null;
    } else if (!place.country && !place.point) {
      return null;
    }
    const call = deps.call || callGridpass;
    const t = Number.isFinite(now) ? now : Date.now();
    const work = (async () => {
      const cov = await call('grid_get_coverage', {}, { now: t });
      if (!isObj(cov) || !Array.isArray(cov.imported)) return null;
      const coverageBySource = new Map();
      const headroomDirs = new Map();      // country -> Set of directions with an imported headroom series
      for (const i of cov.imported) {
        if (!isObj(i) || !str(i.source_id)) continue;
        coverageBySource.set(i.source_id, i);
        const cc = isObj(i.operator) ? str(i.operator.country) : null;
        if (!cc || !Array.isArray(i.metrics) || !i.metrics.includes('headroom')) continue;
        const set = headroomDirs.get(cc.toUpperCase()) || new Set();
        for (const d of (Array.isArray(i.directions) ? i.directions : [])) set.add(d);
        headroomDirs.set(cc.toUpperCase(), set);
      }
      // Load headroom first (a data centre is a load). A country that publishes only generation-export headroom
      // (Japan in the 2026-12-10 release) is shown as that, labelled. No headroom series imported there: no search.
      let direction = 'demand_import';
      if (place.country) {
        const dirs = headroomDirs.get(place.country);
        if (!dirs) return null;
        direction = dirs.has('demand_import') ? 'demand_import' : dirs.has('generation_export') ? 'generation_export' : null;
        if (!direction) return null;
      }
      const args = place.point
        ? { direction, metric: 'headroom', near: { lat: place.point.lat, lon: place.point.lon, radius_km: SEARCH_RADIUS_KM }, sort: 'distance', limit: ROW_LIMIT }
        : { direction, metric: 'headroom', country: place.country, sort: 'value_desc', limit: ROW_LIMIT };
      if (place.point) { args.near.lat = Math.round(args.near.lat * 1000) / 1000; args.near.lon = Math.round(args.near.lon * 1000) / 1000; }
      const res = await call('grid_search_assets', args, { now: t });
      if (!isObj(res) || !Array.isArray(res.results)) return null;
      const attributionBySource = new Map();
      for (const a of (Array.isArray(res.attribution) ? res.attribution : [])) if (isObj(a) && str(a.source_id)) attributionBySource.set(a.source_id, a);
      const rows = res.results.map((r) => gridpassRow(r, { attributionBySource, coverageBySource,
        generatedAt: res.generated_at || cov.generated_at, releaseId: res.release_id })).filter(Boolean).slice(0, ROW_LIMIT);
      if (!rows.length) return null;
      const field = {
        name: GRIDPASS_NAME, role: place.us ? 'cross_check' : 'context',
        scope: place.point ? 'near_site' : 'country',
        ...(place.country ? { country: place.country } : {}),
        ...(place.point ? { point: place.point, radius_km: SEARCH_RADIUS_KM } : {}),
        rows,
        generated_at: str(res.generated_at) || str(cov.generated_at),
        release_id: str(res.release_id),
        source: GRIDPASS_SITE_URL, terms: GRIDPASS_TERMS_URL,
        note: 'Operator-published figures via GridPass, not DC Hub data. Each row keeps its operator’s licence and attribution. '
          + 'Forecast headroom (MVA) is not available MW, an offer or an approval.',
      };
      const sentence = gridpassSentence(field);
      return sentence ? { sentence, field } : null;
    })();
    const budget = Number.isFinite(budgetMs) ? budgetMs : GRIDPASS_TOTAL_BUDGET_MS;
    let timer = null;
    const out = await Promise.race([work, new Promise((res) => { timer = setTimeout(() => res(null), budget); })]);
    if (timer) clearTimeout(timer);
    return out || null;
  } catch { return null; }
}
