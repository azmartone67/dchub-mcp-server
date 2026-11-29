// queue-fuel-answer.mjs -- an interconnection-queue ask by fuel leads with the queue's MW by fuel (item 6a).
//
// WHY. Grok stay-ahead pack 2026-11-28, item 6a: "MISO interconnection queue by fuel, solar versus gas" led with the
// ISO total (250.3 GW) and a request count; no fuel split, and three steps skipped unresolved (analyze_site,
// get_gas_index, get_renewable_energy). The queue rows carry the ISO's own fuel label, and a large share carry none
// (MISO, live 2026-11-28: 220 of 500 rows), so a split that drops them would not sum to the queue.
//
// WHAT. get_refined_queue returns mw_by_fuel (be fix/queue-mw-by-fuel-1128): [{fuel, requests, mw}] over every
// matching row, with an "unlabelled" bucket. The headline names the fuels the question asked first, then the rest by
// MW, unlabelled last, and the total they sum to, dated by the ISO file. Below full access the MW is withheld
// (mw null) and the line gives request counts and says the MW is withheld. Nothing is estimated. Pure; never throws.

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const gw = (mw) => `${(Math.round(mw / 100) / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GW`;
const n = (v) => v.toLocaleString('en-US');

// A word in the question and the labels it names.
const ASKED = [
  [/\bsolar\b/i, /solar|\bpv\b/i], [/\b(?:natural\s+)?gas\b/i, /gas/i], [/\bwind\b/i, /wind/i],
  [/\bstorage\b|\bbatter(?:y|ies)\b/i, /storage|batter/i], [/\bnuclear\b/i, /nuclear/i], [/\bhydro\b/i, /hydro/i],
  [/\bcoal\b/i, /coal/i], [/\bhybrid\b/i, /hybrid/i],
];

function parsed(v) {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}

/** The buckets, ordered: fuels the question names first (in its order), then by MW (or requests), unlabelled last. */
export function orderBuckets(buckets, intent) {
  const t = String(intent || '');
  const named = ASKED.map(([q, lab]) => ({ at: t.search(q), lab })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at);
  const rank = (b) => {
    if (b.fuel === 'unlabelled') return 1e9;
    const i = named.findIndex((x) => x.lab.test(b.fuel));
    return i >= 0 ? i : 1e6;
  };
  return buckets.slice().sort((a, b) => rank(a) - rank(b) || (num(b.mw) ?? 0) - (num(a.mw) ?? 0) || b.requests - a.requests);
}

/** intent_answer for an interconnection_queue by-fuel plan, or null. ctx: { intent, intent_class, fuel_ask }. */
export function buildQueueFuelAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || !ctx.fuel_ask || !['interconnection_queue', 'grid_headroom'].includes(ctx.intent_class)) return null;
    const e = (Array.isArray(executed) ? executed : []).find((x) => x && x.tool === 'get_refined_queue'
      && (x.status === 'executed' || x.status === 'gated_preview'));
    const p = e ? parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result) : null;
    const raw = p && Array.isArray(p.mw_by_fuel) ? p.mw_by_fuel.filter((b) => isObj(b) && one(b.fuel) && Number.isInteger(b.requests)) : [];
    if (!raw.length) return null;
    const fa = isObj(p.filters_applied) ? p.filters_applied : {};
    const iso = one(fa.iso || (e.args && e.args.iso) || '').toUpperCase() || 'US';
    const fr = isObj(p.freshness_by_iso) ? Object.values(p.freshness_by_iso).filter(isObj) : [];
    const d = fr.map((f) => day(f.source_as_of)).filter(Boolean).sort()[0] || null;
    const withheld = raw.some((b) => num(b.mw) == null);
    const buckets = orderBuckets(raw, ctx.intent);
    const totalReq = num(p.count_total_matching) ?? buckets.reduce((a, b) => a + b.requests, 0);
    const totalMw = withheld ? null : (num(p.total_queued_mw) ?? buckets.reduce((a, b) => a + num(b.mw), 0));
    const shown = buckets.slice(0, 8);
    const rest = buckets.slice(8);
    const part = (b) => (withheld ? `${b.fuel} ${n(b.requests)}` : `${b.fuel} ${gw(num(b.mw))} (${n(b.requests)} request${b.requests === 1 ? '' : 's'})`);
    const restReq = rest.reduce((a, b) => a + b.requests, 0);
    const restMw = withheld ? null : rest.reduce((a, b) => a + num(b.mw), 0);
    const restPart = rest.length ? `; ${rest.length} other labels ${withheld ? n(restReq) : `${gw(restMw)} (${n(restReq)})`}` : '';
    const when = d ? `${iso} queue file, as of ${d}` : `${iso} queue file`;
    const headline = withheld
      ? `${iso} active interconnection queue by fuel, in requests (${when}): ${shown.map(part).join(', ')}${restPart}; ${n(totalReq)} requests in all. The MW per fuel is withheld at this access level.`
      : `${iso} active interconnection queue by fuel (${when}): ${shown.map(part).join(', ')}${restPart}; ${gw(totalMw)} across ${n(totalReq)} requests in all. Requested generation, not built capacity.`;
    const unl = buckets.find((b) => b.fuel === 'unlabelled');
    const ne = [];
    if (withheld) ne.push('MW per fuel is withheld at this access level; the request counts are complete.');
    if (unl) ne.push(`"unlabelled" is ${n(unl.requests)} request${unl.requests === 1 ? '' : 's'} the ${iso} file gives no fuel for; it is kept as its own bucket so the fuels sum to the queue.`);
    const facts = buckets.map((b) => ({ tool: 'get_refined_queue', as_of: d, entity: iso, fuel: b.fuel, requests: b.requests,
      mw: withheld ? null : num(b.mw), text: `${iso} queue, ${part(b)}${d ? ` (as of ${d})` : ''}.` }));
    return { kind: 'queue_by_fuel', requested_mw: null, geography: iso, headline, verdict: null,
      evidence: [], not_established: ne, as_of: d, relay: null,
      source: `Source: DC Hub (dchub.cloud), from the ${iso} queue file${d ? `, as of ${d}` : ''}.`, facts };
  } catch (_e) { return null; }
}
