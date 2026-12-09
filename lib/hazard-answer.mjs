// hazard-answer.mjs -- a flood / water / climate plan at a point leads with one figure per hazard step (item 6l).
//
// WHY. Grok stay-ahead pack 2026-11-28, item 6l: "Flood, water and climate risk for a data center site at 39.04,
// -77.49" ran get_water_risk, get_climate_intel and get_disaster_risk, each with figures (FEMA flood zone X at the
// point, Severe (D2) drought in VA for the week of 2026-11-24, ~1,586 cooling degree-days at Dulles), and the lead
// said "no figure in them could be summarised here". No step tool had a fact reader.
//
// WHAT. One reader per hazard tool, each returning at most ONE fact: the best figure that step served at the
// caller's depth, with its source and its date. A withheld or null field is never read (nothing is estimated), and
// a step with no such field returns nothing. buildHazardAnswer joins them, in the order flood, water, climate, for a
// water_climate plan. Pure; nothing here throws.

// No import from plan-step-facts.mjs: it imports this module (BY_TOOL), so the reader stays cycle-free.
const publicFact = (f) => { const o = {}; for (const k of Object.keys(f || {})) if (!k.startsWith('_')) o[k] = f[k]; return o; };

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const pct = (v) => `${Math.round(v * 10) / 10}%`;
const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(Math.round(n * 10) / 10));

function floodFact(p) {
  const fz = isObj(p.flood_zone_at_point) ? p.flood_zone_at_point : null;
  if (fz && one(fz.zone) && fz.status !== 'unavailable') {
    const sub = one(fz.zone_subtype).toLowerCase();
    const sfha = fz.special_flood_hazard_area === true ? 'inside' : fz.special_flood_hazard_area === false ? 'outside' : null;
    const d = day(fz.panel_effective_date);
    return { tool: 'get_disaster_risk', hazard: 'flood', as_of: d,
      text: `Flood: FEMA flood zone ${one(fz.zone)} at the point${sub ? ` (${sub})` : ''}${sfha ? `, ${sfha} the special flood hazard area` : ''}`
        + ` (FEMA National Flood Hazard Layer${one(fz.firm_panel) ? `, panel ${one(fz.firm_panel)}` : ''}${d ? `, effective ${d}` : ''}).` };
  }
  return null;
}

function nriFact(p) {
  const dr = isObj(p.disaster_risk) ? p.disaster_risk : null;
  if (dr && one(dr.rating)) {
    const loc = isObj(p.location) ? p.location : {};
    const where = [one(loc.county) && `${one(loc.county)} County`, one(loc.state)].filter(Boolean).join(', ');
    const d = day(isObj(p.meta) ? p.meta.timestamp : null);
    return { tool: 'get_disaster_risk', hazard: 'natural_hazards', as_of: d,
      text: `Natural hazards: ${where || 'the county'} rates ${one(dr.rating)} on the FEMA National Risk Index`
        + ` (county-level${d ? `, read ${d}` : ''}).` };
  }
  return null;
}

/** FEMA flood zone at the point (NFHL), else the county NRI rating. One fact or null. */
export function disasterFact(p) {
  if (!isObj(p)) return null;
  return floodFact(p) || nriFact(p);
}

// Grok h2h recheck 2026-12-09 (b1): on 12-08 FEMA's point read was down, so b1 led with "Natural hazards: Loudoun County
// ... National Risk Index"; with FEMA back the flood zone replaced that line, and the county's all-hazard rating (the
// "hazard" in "flood, drought and hazard risk") left the answer. Both are said: the point's flood zone, then the
// county rating. Kill: DCHUB_HAZARD_NRI_BESIDE_FLOOD=0 (one fact, as before).
export function disasterFacts(p) {
  if (!isObj(p)) return [];
  const fl = floodFact(p);
  if (!fl || /^(0|false|no|off)$/i.test(String(process.env.DCHUB_HAZARD_NRI_BESIDE_FLOOD || ''))) { const f = disasterFact(p); return f ? [f] : []; }
  const nri = nriFact(p);
  return nri ? [fl, nri] : [fl];
}

/** US Drought Monitor for the point's state: the share in drought (D1+) when served, else the dominant category. */
export function waterFact(p) {
  if (!isObj(p)) return null;
  const lw = isObj(p.latest_week) ? p.latest_week : {};
  const d = day(lw.date);
  const st = one(p.state);
  const src = one(p.source) || 'US Drought Monitor';
  const srcShort = /drought monitor/i.test(src) ? 'US Drought Monitor' : src;
  const d1 = num(lw.d1_pct);
  const dom = one(p.dominant_severity);
  if (d1 == null && !dom) return null;
  const share = d1 != null ? `${pct(d1)} of ${st || 'the state'} in drought (D1 or worse)` : '';
  const domPart = dom ? `${share ? ', ' : `${st ? `${st}: ` : ''}`}dominant category ${dom}` : '';
  return { tool: 'get_water_risk', hazard: 'water', as_of: d,
    text: `Water: ${share}${domPart} (${srcShort}, state-level${d ? `, week of ${d}` : ''}).` };
}

/** NOAA cooling degree-days at the nearest station, else the USGS seismic class. One fact or null. */
export function climateFact(p) {
  if (!isObj(p)) return null;
  const cn = isObj(p.climate_normals_noaa) ? p.climate_normals_noaa : null;
  const cm = cn && isObj(cn.cooling_design_metrics) ? cn.cooling_design_metrics : null;
  const cdd = cm ? num(cm.cooling_degree_days_annual) : null;
  if (cdd != null && (!cn.status || cn.status === 'available')) {
    const stn = isObj(cn.reference_station) ? cn.reference_station : {};
    const km = num(stn.distance_km);
    const vint = one(String(cm.data_vintage == null ? '' : cm.data_vintage));
    const hot = num(cm.extreme_max_dry_bulb_f);
    return { tool: 'get_climate_intel', hazard: 'climate', as_of: /^\d{4}$/.test(vint) ? `${vint}-12-31` : null, vintage: vint || null,
      text: `Climate: ${fmt(cdd)} cooling degree-days a year${hot != null ? `, extreme high ${fmt(hot)}°F` : ''}`
        + ` (NOAA${one(stn.name) ? `, ${one(stn.name)}` : ''}${km != null ? ` ${fmt(km)} km away` : ''}${vint ? `, ${vint} data` : ''}).` };
  }
  const sz = isObj(p.seismic_hazard_usgs) ? p.seismic_hazard_usgs : null;
  const pga = sz ? num(sz.peak_ground_acceleration_g) : null;
  if (sz && pga != null && sz.status !== 'unavailable') {
    return { tool: 'get_climate_intel', hazard: 'seismic', as_of: null,
      text: `Seismic: ${one(sz.hazard_class) || 'hazard'} (peak ground acceleration ${pga}g; ${one(sz.source) || 'USGS'}).` };
  }
  return null;
}

const READERS = { get_disaster_risk: disasterFact, get_water_risk: waterFact, get_climate_intel: climateFact };
const ORDER = ['get_disaster_risk', 'get_water_risk', 'get_climate_intel'];

function parsed(v) {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}

const pointLabel = (args) => {
  const a = isObj(args) ? args : {};
  const lat = num(a.lat), lon = num(a.lon ?? a.lng);
  return lat != null && lon != null ? `${lat}, ${lon}` : null;
};

/** intent_answer for a water_climate plan, or null. ctx: { intent_class }. */
export function buildHazardAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || ctx.intent_class !== 'water_climate') return null;
    const facts = [];
    let point = null;
    const ran = [];
    for (const e of Array.isArray(executed) ? executed : []) {
      if (!e || !READERS[e.tool]) continue;
      ran.push(e.tool);
      if (!(e.status === 'executed' || e.status === 'gated_preview')) continue;
      const p = parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result);
      const fs = !p ? [] : e.tool === 'get_disaster_risk' ? disasterFacts(p) : [READERS[e.tool](p)].filter(Boolean);
      for (const f of fs) facts.push({ ...f, step: e.step });
      point = point || pointLabel(e.args);
    }
    if (!facts.length) return null;
    facts.sort((x, y) => ORDER.indexOf(x.tool) - ORDER.indexOf(y.tool));   // stable: flood before the county rating
    const ne = ORDER.filter((t) => ran.includes(t) && !facts.some((f) => f.tool === t))
      .map((t) => `${t} returned no figure that could be read at this access level.`);
    // Grok buildability h2h 2026-12-08 item 10: when the plan geocoded a street address, the headline names the address
    // the geocoder matched (its label), then the point it read, so the agent can check the match.
    const pl = isObj(ctx.place) && typeof ctx.place.label === 'string' && ctx.place.label.trim() ? ctx.place : null;
    const plPoint = pl && num(pl.lat) != null && num(pl.lon) != null ? `${num(pl.lat)}, ${num(pl.lon)}` : null;
    if (pl && plPoint) point = plPoint;
    const matched = pl ? pl.label.trim().slice(0, 160) : null;
    const where = matched ? `Site at ${matched} (matched address; ${point || plPoint})` : point ? `Site at ${point}` : 'The site';
    const headline = `${where}: ${facts.map((f) => f.text).join(' ')}`;
    const dates = facts.map((f) => f.as_of).filter((x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
    return { kind: 'water_climate', requested_mw: null, geography: point || null, ...(matched ? { matched_address: matched } : {}), headline, verdict: null,
      evidence: [], not_established: ne, as_of: dates[0] || null, relay: null,
      source: 'Source: DC Hub (dchub.cloud), each figure dated in its own fact.',
      facts: facts.map((f) => publicFact({ ...f, entity: point })) };
  } catch (_e) { return null; }
}
