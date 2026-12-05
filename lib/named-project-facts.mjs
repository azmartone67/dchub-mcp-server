// named-project-facts.mjs -- the answer line for a name lookup (owner note 2026-11-18, feature 4).
//
// get_pipeline name= and search_facilities name= (dchub-backend util/project_lookup) return `name_lookup`
// {query, matched, best_match_index, message} and the matched records in `data`, best first. This turns that
// into one dated sentence for execute_plan's facts[]. It reads only fields the step returned at the caller's
// depth: a field the preview withheld (nulled by the trim, or marked <field>_withheld by the backend) is said
// as withheld, never filled in; a field the record does not state is said as not stated.

import { spokenDay } from './cite-day.mjs';
import { lookupProjectName } from './project-names.mjs';
import { reconcileOwnershipRow, ownershipTrioOn, ownershipAsk, ownershipLines, ownershipTrio, newestEvidence,
  evidenceText, placeOf } from './ownership-trio.mjs';

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : String(n));

export const NAMED_WITHHELD = 'withheld at this access level';

export function isNameLookup(p) {
  return isObj(p) && isObj(p.name_lookup);
}

function withheld(rec, key) {
  return rec[`${key}_withheld`] === true || rec[`_${key}_in_pro`] === true
    || (rec[key] === null && Object.prototype.hasOwnProperty.call(rec, key) && !one(rec[`${key === 'stated_mw' ? 'mw' : key}_basis`]).startsWith('no '));
}

export function namedLookupFacts(tool, p) {
  try {
    const nl = p.name_lookup;
    const q = one(nl.query);
    // 2026-11-28 (Grok stay-ahead item 1): a lookup held to the state the question named lists same-name records
    // outside it under name_lookup.alternatives. They are named as alternatives, after the answer, never as it.
    const alts = (Array.isArray(nl.alternatives) ? nl.alternatives : []).filter((a) => isObj(a) && one(a.name)).slice(0, 3);
    const altLine = alts.length
      ? ` Alternatives outside ${one(nl.place && nl.place.state) || 'the place asked'}, not the answer: `
        + alts.map((a) => `${one(a.name)} (${one(a.state) || 'state not recorded'})`).join('; ') + '.'
      : '';
    if (nl.matched === false) {
      const msg = one(nl.message) || `No record matches "${q}" in DC Hub's facility registry or construction pipeline.`;
      // The backend's place message already says alternatives are listed; the names follow it.
      return [{ tool, as_of: null, entity: q || null, text: `${msg.replace(/\.$/, '')} (DC Hub name lookup).${altLine}` }];
    }
    const rows = Array.isArray(p.data) ? p.data : [];
    const rec0 = rows[Number.isInteger(nl.best_match_index) ? nl.best_match_index : 0];
    if (!isObj(rec0) || !one(rec0.name)) return [];
    // December plan (owner): a row with an `ownership` block is read through it (lib/ownership-trio.mjs), so the
    // legacy top-level developer (the row's provider, i.e. its operator) is never said as the developer.
    const trioOn = ownershipTrioOn() && isObj(rec0.ownership);
    const rec = trioOn ? reconcileOwnershipRow(JSON.parse(JSON.stringify(rec0))) : rec0;
    const parts = [];
    const dev = one(rec.developer);
    if (trioOn) {
      const t = ownershipTrio(rec);
      if (t.operator.status === 'in_record') parts.push(`operator ${t.operator.value}`);
      if (dev) parts.push(`developer ${dev}`);
    } else if (dev) parts.push(`developer ${dev}`);
    const place = trioOn ? placeOf(rec) : [one(rec.city), one(rec.county), one(rec.state)].filter(Boolean).join(', ');
    if (place) parts.push(place);
    const status = one(rec.status);
    if (status) parts.push(`status ${status}`);
    else if (withheld(rec, 'status')) parts.push(`status ${NAMED_WITHHELD}`);
    const mw = num(rec.stated_mw);
    if (mw != null) parts.push(`${fmt(mw)} MW stated`);
    else if (withheld(rec, 'stated_mw')) parts.push(`MW ${NAMED_WITHHELD}`);
    else parts.push('no MW stated');
    const cod = one(rec.expected_cod);
    if (cod) parts.push(`expected completion ${cod}`);
    else if (withheld(rec, 'expected_cod')) parts.push(`expected completion ${NAMED_WITHHELD}`);
    else parts.push('no completion date stated');
    const src = one(rec.source_url);
    if (src) parts.push(`source ${src}`);
    const asOf = spokenDay(one(rec.as_of));
    const recName = tool === 'get_pipeline' ? lookupProjectName(rec) : one(rec.name);   // 5.88: never a headline
    const others = rows.length > 1 ? ` ${rows.length - 1} other matching record${rows.length - 1 === 1 ? ' is' : 's are'} listed beside it.` : '';
    const extra = trioOn ? { ownership: ownershipTrio(rec), evidence_newest: newestEvidence(rec, { locked: p._locked_fields }) } : {};
    const fact = { tool, as_of: asOf, entity: q || one(rec.name), ...extra,
      text: `"${q || one(rec.name)}": best match ${recName} (${parts.join('; ')})`
        + ` (DC Hub name lookup${asOf ? `, record as of ${asOf}` : ''}).${others}${altLine}` };
    // The reconciled row and its place ride along for the ownership lead only (not enumerable: never serialised).
    if (trioOn) { Object.defineProperty(fact, '_rec', { value: rec }); Object.defineProperty(fact, 'place', { value: place }); }
    return [fact];
  } catch (_e) { return []; }
}

// ---- planner 5.42: the named_campus answer (Grok 2026-11-18 evening, item 5) ----
// "status and power plan of the Stargate Abilene data center campus" led with the market's DCPI verdict alone and
// never named the project. The answer now leads with the name lookup's best match (or its no-match sentence), then
// the market verdict. A lookup step whose response carries no name_lookup block (a backend that ignored name=)
// returned rows that were not looked up by name: none of them is passed on, and the lead says no record matched.
const parsedObj = (v) => {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
};
export const namedNoMatch = (name) => `No DC Hub record matched "${name}" in this read.`;

export function buildNamedCampusAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || ctx.intent_class !== 'named_campus') return null;
    const name = one(ctx.campus);
    const steps = [];
    for (const e of Array.isArray(executed) ? executed : []) {
      if (!e || !(e.status === 'executed' || e.status === 'gated_preview')) continue;
      const p = parsedObj((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result);
      if (p) steps.push({ e, p });
    }
    const lookups = steps.filter((s) => (s.e.tool === 'get_pipeline' || s.e.tool === 'search_facilities') && s.e.args && one(s.e.args.name));
    if (!lookups.length) return null;
    const q = name || one(lookups[0].e.args.name);
    const facts = [];
    // get_pipeline first (the full record at the caller's depth), then the registry search.
    const order = (t) => (t === 'get_pipeline' ? 0 : 1);
    const real = lookups.filter((s) => isNameLookup(s.p)).sort((a, b) => order(a.e.tool) - order(b.e.tool));
    const hit = real.find((s) => s.p.name_lookup.matched !== false && namedLookupFacts(s.e.tool, s.p).length);
    let lead;
    let lines = null;
    if (hit) {
      const f = namedLookupFacts(hit.e.tool, hit.p)[0];
      facts.push({ ...f, step: hit.e.step });
      lead = f.text;
      // December plan (owner): a who-owns / operates / develops ask leads with the campus and three labelled lines,
      // each with its source and as_of or "not in record"; then the record's newest evidence item.
      if (f._rec && ownershipAsk(ctx.intent)) {
        const r = f._rec;
        const where = f.place ? `, ${f.place}` : '';
        const d = f.as_of ? `, record as of ${f.as_of}` : '';
        lines = [`"${q}": ${hit.e.tool === 'get_pipeline' ? lookupProjectName(r) : one(r.name)}${where} (best match, DC Hub name lookup${d})`, ...ownershipLines(r), `${evidenceText(f.evidence_newest)}`];
        lead = lines.join('. ').replace(/\.\./g, '.');
      }
    } else if (real.length) {
      const f = namedLookupFacts(real[0].e.tool, real[0].p)[0];
      lead = f ? f.text : namedNoMatch(q);
      if (f) facts.push({ ...f, step: real[0].e.step });
    } else {
      lead = namedNoMatch(q);
      facts.push({ tool: lookups[0].e.tool, step: lookups[0].e.step, as_of: null, entity: q, text: lead });
    }
    const ne = [];
    if (!real.length) ne.push(`The lookup steps did not read by name in this run, so the rows they returned are not "${q}" and are not reported.`);
    const dc = steps.find((s) => s.e.tool === 'get_market_dcpi_rank');
    let vLine = '';
    if (dc) {
      const v = one(dc.p.verdict).toUpperCase();
      const sc = num(dc.p.composite_score);
      const mk = one(dc.p.market_name) || one(dc.e.args && dc.e.args.market_slug);
      const d = spokenDay(one(dc.p.computed_at));
      if (/^(BUILD|CAUTION|AVOID)$/.test(v)) {
        vLine = `${mk ? `${mk} ` : ''}Data Center Power Index (DCPI) verdict for the market: ${v}${sc != null ? `, ${sc}/100` : ''}${d ? ` (as of ${d})` : ''}.`;
        facts.push({ tool: 'get_market_dcpi_rank', step: dc.e.step, entity: mk || null, as_of: d, text: vLine });
      }
    }
    const dates = facts.map((f) => f.as_of).filter((x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
    const hf = hit ? facts[0] : null;
    return { kind: 'named_campus', requested_mw: null, geography: q, headline: [lead, vLine].filter(Boolean).join(' '),
      ...(lines ? { headline_lines: [...lines, ...(vLine ? [vLine] : [])], ownership: hf.ownership, evidence_newest: hf.evidence_newest } : {}),
      verdict: null, evidence: facts.map((f) => f.text), not_established: ne, as_of: dates[0] || null, relay: null,
      source: 'Source: DC Hub (dchub.cloud), each figure dated in its own fact.',
      facts: facts.map(({ tool, step, as_of, entity, text }) => ({ tool, step, as_of, entity, text })) };
  } catch (_e) { return null; }
}
