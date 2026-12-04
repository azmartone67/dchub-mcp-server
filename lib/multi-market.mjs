// multi-market.mjs: a siting or timing question that names two or more tracked markets (Grok -> Brain 2026-12-03).
//
// WHY. Live 2026-12-03, keyed and keyless: "Where can I find 50 MW of available power near Columbus OH or Dallas TX ...,
// and what are the DCPI verdicts?" planned ONE get_market_dcpi_rank (the first market), led "Siting read for 50 MW,
// ERCOT/PJM (ISO): DCPI AVOID (columbus)" and never said Dallas. The queue read carried no grid, so it counted every US
// queue and dated the answer 2026-07-16, CAISO's file, for a question about PJM and ERCOT.
//
// WHAT. Pure helpers: the per-market card steps and the grid union for a capacity_search plan (planNamedMarkets), the
// lines that say every named market, read or not (marketLines), and the scope words ("Columbus (PJM) and Dallas (ERCOT)").
// A named market with no card in the run is said as not scored, never dropped. One sentence per market, so the keyless
// hold scrub (lib/dcpi-hold-verdicts.mjs) can take one market's verdict without taking its neighbour's.
// Kill switch DCHUB_MULTI_MARKET_PLAN=0. Nothing here throws or does I/O.
import { ttpBandOf, ttpText, besideVerdict, besideBasis, fiberLandFull } from './market-one-reading.mjs';
import { dcpiMarketBySlug, usStateCode, askedMarketName } from './dcpi-market-match.mjs';
import { anchorMarketForState } from './dc-power-place.mjs';

export const MAX_MARKETS = 4;
const GRIDS = new Map([['PJM', 'PJM'], ['ERCOT', 'ERCOT'], ['MISO', 'MISO'], ['SPP', 'SPP'], ['CAISO', 'CAISO'],
  ['NYISO', 'NYISO'], ['ISO-NE', 'ISONE'], ['ISONE', 'ISONE']]);
const base = (s) => String(s || '').trim().toLowerCase();
const bare = (s) => base(s).replace(/-[a-z]{2}$/, '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function multiMarketOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_MULTI_MARKET_PLAN) ?? '').trim());
}

/** The index row for a planner slug ("columbus", "columbus-oh"), or null. */
export function indexRow(slug) { return dcpiMarketBySlug(base(slug)) || dcpiMarketBySlug(bare(slug)); }
/** The one state a market sits in (the index row lists states), or null. */
export function marketState(slug) { const r = indexRow(slug); return r && Array.isArray(r.states) && r.states.length === 1 ? r.states[0] : null; }
export function marketName(slug) {
  const r = indexRow(slug);
  return (r && r.name) || bare(slug).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}
function rtoOf(slug) { const r = indexRow(slug); return (r && GRIDS.get(String(r.rto || '').toUpperCase())) || null; }

/** The comma union of the named markets' US ISOs, or null when any of them is on no ISO (its queue is not in the feed). */
export function gridUnion(slugs) {
  const out = [];
  for (const s of slugs) { const g = rtoOf(s); if (!g) return null; if (!out.includes(g)) out.push(g); }
  return out.length ? out.join(',') : null;
}

/** Every named market gets its own card, right where the class reads its one card; queue and retirements are held to the
 *  markets' grids when no grid is bound. Edits `seq` in place; returns the markets given a step, or null when not applicable. */
export function planNamedMarkets(seq, slugs, { iso = null } = {}) {
  const want = [...new Set((Array.isArray(slugs) ? slugs : []).map(base).filter(Boolean))].slice(0, MAX_MARKETS);
  if (want.length < 2 || !Array.isArray(seq)) return null;
  const at = seq.findIndex((s) => s && s.tool === 'get_market_dcpi_rank');
  if (at < 0) return null;
  const card = (slug) => ({ step: 0, tool: 'get_market_dcpi_rank', depends_on: [], estimated_calls: 1,
    why: `DCPI card for ${slug}, a market the question named: BUILD/CAUTION/AVOID verdict, composite_score and time to power. Every named market gets the same read. Independent; runs in parallel.`,
    args_hint: { market_slug: slug } });
  seq.splice(at, 1, ...want.map(card));
  const grids = iso ? null : gridUnion(want);
  if (grids) {
    for (const s of seq) {
      if (s.tool === 'get_refined_queue' && !(s.args_hint && (s.args_hint.iso || s.args_hint.state))) s.args_hint = { ...s.args_hint, iso: grids };
      if (s.tool === 'get_retirement_headroom' && !(s.args_hint && s.args_hint.region_iso)) s.args_hint = { ...s.args_hint, region_iso: grids };
    }
  }
  seq.forEach((s, i) => { s.step = i + 1; });
  return want;
}

/** The 2 to MAX_MARKETS tracked markets an outlook question names ("the DCPI verdict for Phoenix and Atlanta"), or null.
 *  The outlook class reads one market and refused two, so the question came back with no figure (5.76, 2026-12-04).
 *  More than MAX_MARKETS stays unresolved: a plan never reads some of the named markets and drops the rest. */
export function outlookMarkets(d) {
  const u = multiMarketOn() && d && d.__outlook && d.__outlook.unresolved;
  if (!u || u.kind !== 'multiple_markets' || !Array.isArray(u.markets)) return null;
  const s = [...new Set(u.markets.map((m) => base(m && m.slug)))];
  return s.length >= 2 && s.length <= MAX_MARKETS && s.every((x) => x && indexRow(x)) ? s : null;
}

/** "Columbus (PJM) and Dallas (ERCOT)". */
export function marketsScope(slugs) {
  const t = slugs.slice(0, MAX_MARKETS).map((s) => { const r = indexRow(s); const g = r && (r.rto || null); return `${marketName(s)}${g ? ` (${g})` : ''}`; });
  return t.length < 2 ? (t[0] || '') : `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}`;
}

/** One sentence per named market, in the order named.
 *  reads: [{ slug, requested, verdict, composite_score, time_to_power_months, step }]; heldOf(slug) -> the caller may not
 *  see this market's verdict. Returns { lines, rows, missing, detail }: detail = the whole fiber and land sentences.
 *  intelOf(slug) -> the market's get_market_intel payload, or null; asked -> {fiber, land}: 5.83 says its MW by status,
 *  and fiber and land when asked, after the verdict lines. */
export function marketLines(slugs, reads, { heldOf = () => false, dayOf = () => null, intelOf = () => null, asked = {} } = {}) {
  const lines = []; const rows = []; const missing = []; const beside = []; const basis = []; const detail = [];
  for (const s of slugs.slice(0, MAX_MARKETS)) {
    const nm = marketName(s);
    const ip = intelOf(s);
    const bv = ip ? besideVerdict(ip, asked) : null;
    if (bv && bv.text) { beside.push(`${nm}: ${bv.text}.`); basis.push(bv.basis); }
    if (ip) detail.push(...fiberLandFull(ip, asked).map((text) => ({ text, market: s, payload: ip })));
    // Exact slug first: Portland OR and Portland ME are two markets with one bare name.
    const r = (reads || []).find((x) => [x.slug, x.requested].some((v) => v && String(v).toLowerCase() === String(s).toLowerCase()))
      || (reads || []).find((x) => [x.slug, x.requested].some((v) => v && (base(v) === base(s) || bare(v) === bare(s))));
    if (!r) {
      const t = heldOf(s) ? `${nm}: DCPI verdict not available for this market right now.` : `${nm}: not scored in this answer.`;
      lines.push(t); missing.push(t); continue;
    }
    const m = num(r.time_to_power_months); const d = dayOf(r);
    // 5.83: the open band on every client, the months after it only where the read served them.
    const band = r.time_to_power_band || ttpBandOf({ time_to_power_months: m }) || ttpBandOf(ip);
    const t = ttpText(m, band);
    lines.push(`${nm}: DCPI ${r.verdict}${t ? `, ${t}` : ''}${d ? ` (as of ${d})` : ''}.`);
    rows.push({ market_slug: r.slug || s, verdict: r.verdict, composite_score: num(r.composite_score), time_to_power_months: m, time_to_power_band: band, as_of: d });
  }
  // 5.79 (Grok 2026-12-03): a fifth market was dropped without a word. It is said, first, so a length cut cannot lose it.
  const over = overCapLine(slugs);
  if (over) { lines.unshift(over); missing.push(over); }
  lines.push(...beside, ...[besideBasis(basis)].filter(Boolean));
  return { lines, rows, missing, detail };
}

/** "Not read: Chicago. One answer reads up to 4 markets; ask about the rest separately.", or ''. */
export function overCapLine(slugs) {
  const rest = (Array.isArray(slugs) ? slugs : []).slice(MAX_MARKETS).map(marketName);
  return rest.length ? `Not read: ${rest.join(', ')}. One answer reads up to ${MAX_MARKETS} markets; ask about the rest separately.` : '';
}

// Grok 2026-12-03: "How long to get power for 100 MW in Ohio", keyless: the plan's DCPI card was skipped (no market named)
// and the answer said only that time to power is withheld. A state with no market named reads the card of the state's
// anchor market (the one the gas and mix plans already use), and the answer says it is that market's verdict, not the
// state's. Returns the slug bound, or null.
export function bindStateAnchor(seq, slug) {
  const s = slug && Array.isArray(seq) ? seq.find((x) => x && x.tool === 'get_market_dcpi_rank') : null;
  // A plan that searches areas (find_sites) already carries each area's own market verdict.
  if (!s || seq.some((x) => x && x.tool === 'find_sites') || !/^</.test(String((s.args_hint && s.args_hint.market_slug) || ''))) return null;
  s.args_hint = { ...s.args_hint, market_slug: slug };
  s.why = `The question named a state and no tracked market: the DCPI card of ${marketName(slug)}, DC Hub's reference market for the state, gives a direction (BUILD/CAUTION/AVOID). It is that market's verdict, not a statewide one. Independent; runs in parallel.`;
  return slug;
}
/** The anchor market of the one state a question names, when its signals name nothing finer (market, city, metro, point); else null.
 *  The planner and the answer both read it, so the answer never calls a market the question named a reference market. */
export function stateAnchorOf(sig, named) {
  const d = sig || {};
  if (!multiMarketOn() || (named || []).length || (d.__namedMarkets || []).length || (d.states || []).length > 1) return null;
  if (d.market || d.__citySlug || d.coords || d.__facMetro || d.__outlook) return null;
  return anchorMarketForState(d.state || d.stateFromPlace);
}
/** "Direction: DCPI AVOID in Columbus, DC Hub's reference market for OH (as of ...); not a statewide verdict." */
export function anchorLine(state, read, day) {
  return `Direction: DCPI ${read.verdict} in ${marketName(read.requested || read.slug)}, DC Hub's reference market for ${state}${day ? ` (as of ${day})` : ''}; not a statewide verdict.`;
}

// 5.77 (Grok 2026-12-03 2:45 PM recheck): keyless "Columbus OH or Dallas TX" was intent_class unknown and ran
// discover_tools only. A question that is nothing but tracked market names is an outlook ask on them: each market's card.
// 5.79 (Grok 2026-12-03 6:05 PM): "Columbus or Dallas for 20 MW" still was: the size is part of the same ask.
const SIZE_RE = /\b\d[\d,]*(?:\.\d+)?\s*(?:mw|gw|kw|megawatts?|gigawatts?|kilowatts?)\b/gi;
const BARE_FILLER = /^(?:load|capacity|build|site|sites|location|should|would|i|we|do|it|my|our|new|ai|campus|facility|project|or|and|vs|versus|the|a|an|in|for|near|around|us|usa|dc|dcpi|data|cent(?:er|re)s?|markets?|metros?|areas?|regions?|power|please|which|what|about|how|better|best|is|are|of|than|then|compare|compared|to|with|between|either|both|verdicts?|scores?|greater|city)$/i;
/** True when every word of `text` is a named market's, its state's, or filler. Pure. */
export function barePlacesAsk(text, slugs) {
  const want = (Array.isArray(slugs) ? slugs : []).filter(indexRow);
  if (!multiMarketOn() || !want.length || want.length !== (slugs || []).length) return false;
  let t = ` ${String(text || '').replace(SIZE_RE, ' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  if (t.length > 240) return false;
  for (const s of want) {
    const names = [marketName(s), bare(s)].map((n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
    const hit = names.find((n) => n && t.includes(` ${n} `));
    if (!hit) return false;
    t = t.replaceAll(` ${hit} `, '  ');
  }
  // "north carolina", "new york": two-word state names first.
  t = t.replace(/\b(?:new|north|south|west|rhode)\s+[a-z]+\b/g, (m) => (usStateCode(m.replace(/\s+/g, ' ')) ? ' ' : m));
  return t.split(/\s+/).filter(Boolean).every((w) => BARE_FILLER.test(w) || !!usStateCode(w));
}

// 5.78 (Grok 2026-12-03 8:20 PM recheck): "Pipeline projects in Midland TX, Upper Peninsula MI and Williston ND" planned one
// get_pipeline with no place and answered with Norwegian projects; "in Dallas and Atlanta" read Texas alone. A project
// question that names two or more tracked markets reads each market's pipeline.
// The state comes from the market's grid, never from the code alone: the index writes Frankfurt "DE" and Mumbai "IN".
const US_ISOS = new Set(['ERCOT', 'PJM', 'NYISO', 'WECC', 'SOCO', 'MISO', 'AK', 'ISONE', 'SERC', 'FRCC', 'TVA', 'CAISO', 'HECO', 'SPP', 'WAPA']);
/** The US states a market sits in, or [] when it is outside the US or not tracked. Northern Virginia is no index market. */
export function usMarketStates(slug) {
  if (base(slug) === 'northern-virginia') return ['VA'];
  const r = indexRow(slug);
  return r && US_ISOS.has(String(r.iso || '').toUpperCase()) && Array.isArray(r.states) ? r.states : [];
}
/** The state a market with no project on record reads next, or null (a two-state market has no one state). */
export function pipelineFallbackState(slug) { const st = usMarketStates(slug); return st.length === 1 ? st[0] : null; }
const known = (slug) => base(slug) === 'northern-virginia' || !!indexRow(slug);
/** Replaces `seq` with one get_pipeline per named market; returns { markets, over } (over: past MAX_MARKETS, not read), or null when not applicable
 *  (fewer than two places, or a slug not tracked). `operational` adds each market's brief;
 *  `unmatched` are places the question named that match no one tracked market: the answer says they were not read. */
export function planNamedPipelines(seq, slugs, { operational = false, unmatched = [], text = '' } = {}) {
  const want = [...new Set((Array.isArray(slugs) ? slugs : []).map((s) => { const r = indexRow(s); return r ? r.slug : base(s); }).filter(Boolean))];
  const first = Array.isArray(seq) ? seq.find((s) => s && s.tool === 'get_pipeline') : null;
  if (!multiMarketOn() || !first || !want.length || want.length + unmatched.length < 2 || !want.every(known)) return null;
  const over = want.splice(MAX_MARKETS);   // said as not read, never dropped
  const h = first.args_hint || {};
  const keep = Object.fromEntries(['status', 'min_capacity_mw'].filter((k) => h[k] != null).map((k) => [k, h[k]]));
  const src = seq.find((s) => s && s.tool === 'source_capacity');
  const out = want.map((slug) => ({ tool: 'get_pipeline', depends_on: [], estimated_calls: 1, named_pipeline: true,
    why: `Data-center projects on record in ${marketName(slug)}, a market the question named (company, stage, MW where served). Every named market gets the same read; one with none on record reads its state and says so. Independent; runs in parallel.`,
    args_hint: { market_slug: slug, ...keep, limit: 10 } }));
  if (operational) for (const slug of want) out.push({ tool: 'get_market_intel', depends_on: [], estimated_calls: 1, operational_side: true,
    why: `The operational side for ${marketName(slug)}: facilities tracked and the MW of those that report capacity (a floor), dated.`, args_hint: { market: slug } });
  if (src) { const a = { ...(src.args_hint || {}) }; delete a.state; delete a.market; out.push({ ...src, args_hint: { ...a, location: [...new Set(want.flatMap((m) => { const st = usMarketStates(m); return st.length ? st : [marketName(m)]; }))].join(', ') } }); }
  seq.splice(0, seq.length, ...out.map((s, i) => ({ ...s, step: i + 1 })));
  // 5.82 (Grok 2026-12-04): a market asked for by another name ("Upper Michigan") is said by that name too.
  const asked = {};
  for (const m of [...want, ...over]) { const n = askedMarketName(text, m); if (n && n !== marketName(m)) asked[m] = n; }
  return { markets: want, over, not_matched: unmatched, ...(Object.keys(asked).length ? { asked_as: asked } : {}) };
}
