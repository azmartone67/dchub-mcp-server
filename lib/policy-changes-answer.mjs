// policy-changes-answer.mjs -- a "what changed in policy / tariffs for <place>" plan leads with dated policy items.
//
// WHY. Grok stay-ahead pack 2026-11-28, item 6i: "What changed recently in grid policy and tariffs for large loads in
// Northern Virginia?" routed to changes_delta and led with the generic change feed ("1 facilities new, 3 news new").
// The question asked for policy, and DC Hub's corpus (semantic_search / search_intelligence) holds dated, sourced items on exactly that
// (Virginia SCC transmission-cost rulings, the Dominion merger hearing on data-center rates).
//
// WHAT. The planner adds a semantic_search step (policy_read) to a changes plan whose text names policy words and
// a place. This reads that step: the items whose title names the place (or its state, utility or regulator), newest
// first, three at most, each with its title, publisher and day, and its link in facts[]. When no item names the
// place, it says so rather than leading with items about somewhere else. Pure; nothing here throws.

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

export const POLICY_ITEMS_MAX = 3;
// The planner reads the corpus through semantic_search (on execute_plan's read-only list); search_intelligence reads
// the same /api/v1/rag/search corpus and the same result shape.
const POLICY_TOOLS = new Set(['semantic_search', 'search_intelligence']);

// A title is a policy item when it names a rule, a rate, a ruling or the bodies that make them. "Demand for data
// center land remains high in Virginia" is market news, not policy (live 2026-11-28).
const POLICY_TITLE_RE = /\b(?:tariffs?|rates?|ratepayers?|bills?|laws?|legislat\w*|rules?|regulat\w*|moratori\w*|tax(?:es)?|scc|ferc|puc[a-z]?|polic(?:y|ies)|costs?|hearings?|decisions?|rulings?|zoning|controls|mergers?|commission|transparency|bargain|ordinances?|permits?)\b/i;
export const isPolicyTitle = (t) => POLICY_TITLE_RE.test(String(t || ''));

// The words that tie a headline to a state without naming it: its main utilities and its regulator.
const STATE_TERMS = {
  VA: ['virginia', 'dominion', 'loudoun', 'prince william', 'ashburn', 'scc'],
  TX: ['texas', 'ercot', 'puct', 'oncor', 'centerpoint'],
  GA: ['georgia', 'georgia power', 'atlanta'],
  OH: ['ohio', 'aep', 'puco', 'columbus'],
  AZ: ['arizona', 'aps', 'srp', 'phoenix'],
  IL: ['illinois', 'comed', 'chicago'],
  OR: ['oregon', 'pacific power', 'portland general'],
  IN: ['indiana', 'nipsco', 'duke energy indiana'],
  PA: ['pennsylvania', 'ppl', 'peco'],
  NC: ['north carolina', 'duke energy'],
};

/** Lowercase terms a title must contain one of to be about the place. */
export function placeTerms(label, state) {
  const out = new Set();
  const l = one(label).toLowerCase();
  if (l) out.add(l);
  const st = typeof state === 'string' ? state.toUpperCase() : '';
  for (const t of STATE_TERMS[st] || []) out.add(t);
  return [...out].filter((t) => t.length >= 3);
}

const hit = (title, terms) => {
  const t = ` ${one(title).toLowerCase()} `;
  return terms.some((w) => new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`).test(t));
};

function parsed(v) {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}

/** The dated, sourced items a search_intelligence result holds: { title, source, day, url }. */
export function policyItems(p) {
  const rows = isObj(p) && Array.isArray(p.results) ? p.results : [];
  const out = [];
  for (const r of rows) {
    if (!isObj(r)) continue;
    const c = isObj(r.cite) ? r.cite : {};
    const title = one(c.title || r.title);
    const d = day(c.published_at) || day(r.as_of);
    const source = one(c.source || r.source);
    if (!title || !d || !source) continue;   // undated or unsourced: not an item this answer can cite
    out.push({ title, source, day: d, url: one(c.url || r.url) || null });
  }
  return out;
}

/** intent_answer for a changes_delta plan that read policy items, or null. ctx: { intent_class, place_label, state, state_name }. */
export function buildPolicyChangesAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || ctx.intent_class !== 'changes_delta') return null;
    const e = (Array.isArray(executed) ? executed : []).find((x) => x && POLICY_TOOLS.has(x.tool));
    if (!e) return null;
    const label = one(ctx.place_label) || one(ctx.state) || 'the place asked';
    const p = (e.status === 'executed' || e.status === 'gated_preview')
      ? parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result) : null;
    const terms = placeTerms(ctx.place_label, ctx.state);
    const stateName = one(ctx.state_name);
    const items = policyItems(p).filter((it) => isPolicyTitle(it.title) && (!terms.length || hit(it.title, terms)));
    // Newest first; the same headline from two feeds is said once.
    const seen = new Set();
    const top = items.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
      .filter((it) => { const k = it.title.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
      .slice(0, POLICY_ITEMS_MAX);
    const ne = [];
    let headline;
    if (top.length) {
      const wide = stateName && stateName.toLowerCase() !== label.toLowerCase() ? ` (${stateName}-wide items included)` : '';
      headline = `Newest policy and tariff items for ${label}${wide} in DC Hub's corpus: `
        + top.map((it, i) => `(${i + 1}) "${it.title}" (${it.source}, ${it.day})`).join('; ') + '.';
      if (top.length < POLICY_ITEMS_MAX) ne.push(`Only ${top.length} dated, sourced item${top.length === 1 ? '' : 's'} naming ${label} came back in this read.`);
    } else {
      headline = `No dated policy or tariff item naming ${label} came back from DC Hub's corpus in this read; the change feed below is the whole-platform delta, not a policy read.`;
      ne.push(`No dated policy or tariff item naming ${label} is in this read.`);
    }
    const facts = top.map((it) => ({ tool: e.tool, as_of: it.day, entity: label,
      text: `"${it.title}" (${it.source}, ${it.day}).`, ...(it.url ? { url: it.url } : {}) }));
    return { kind: 'policy_changes', requested_mw: null, geography: label, headline, verdict: null,
      evidence: [], not_established: ne, as_of: top.length ? top[top.length - 1].day : null, relay: null,
      source: 'Source: DC Hub (dchub.cloud) corpus; each item names its publisher and day.', facts };
  } catch (_e) { return null; }
}
