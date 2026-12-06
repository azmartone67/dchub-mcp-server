// market-providers.mjs: who the colocation providers are in a market, from the market brief (get_market_intel
// top_providers). Pure; never throws.
//
// Grok 2026-12-05: "Who are the leasable colocation providers in Phoenix?" led with Vantage, QTS and Flexential, while
// a keyed call named CyrusOne PHX8, Aligned and Stream. Both were accidents of row order: the keyed facility table ties
// every Phoenix row on confidence and sorts by a hashed id, and the keyless preview reads 5 rows of another table. The
// market brief ranks operators by facilities on record and serves the same list to keyed and keyless callers, so a
// providers question leads with it.
import { selfBuildRow } from './self-build.mjs';
import { spokenDay } from './cite-day.mjs';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// The question asks who the providers or operators are ("Who are the colocation providers in Dallas?", "colocation
// providers in Frankfurt and their capacity", "which operators run colocation in Phoenix").
const PROVIDERS_RE = /\b(?:providers?|operators?|vendors?)\b|\bwho\s+(?:are|is|runs?|operates?|offers?|provides?)\b/i;
export function providersAsk(text) { return PROVIDERS_RE.test(String(text || '').slice(0, 1000)); }

// Large US colocation markets read for a US-wide providers question (no metro named): the market brief is per market,
// and DC Hub has no national provider ranking. The answer names the markets it read.
export const US_PROVIDER_MARKETS = Object.freeze([
  { slug: 'northern-virginia', label: 'Northern Virginia' },
  { slug: 'dallas', label: 'Dallas' },
  { slug: 'phoenix', label: 'Phoenix' },
]);

const held = (p, k) => p[`_${k}_withheld`] === true || p[`_${k}_in_pro`] === true;

/** One market brief's providers: {where, as_of, names: ["CyrusOne (12)", ...], withheld} or null. */
export function briefProviders(p, fallbackWhere = '') {
  if (!isObj(p)) return null;
  const where = (isObj(p.market) && typeof p.market.name === 'string' && p.market.name.trim()) || fallbackWhere || '';
  const asOf = spokenDay(p.as_of) || (isObj(p.citation) ? spokenDay(p.citation.as_of) : null);
  const top = Array.isArray(p.top_providers) ? p.top_providers.filter(isObj) : [];
  if (!top.length) {
    if (!held(p, 'top_providers')) return null;
    return { where, as_of: asOf, names: [], withheld: true, count_withheld: held(p, 'facility_count'), mw_withheld: held(p, 'total_power_mw') || held(p, 'mw') };
  }
  // A cloud operator's own campuses are not space a buyer can lease (lib/self-build.mjs), so it is not a provider here.
  const names = top.filter((r) => typeof r.name === 'string' && r.name.trim() && !selfBuildRow({ provider: r.name }))
    .slice(0, 5).map((r) => `${r.name.trim()}${num(r.facilities) != null ? ` (${r.facilities})` : ''}`);
  return names.length ? { where, as_of: asOf, names, withheld: false } : null;
}

/**
 * The providers lead from the market-brief steps of a plan ({tool, args, p} each), or null when none served a list
 * and none said its list is withheld.
 */
export function marketProvidersLine(steps) {
  const briefs = (Array.isArray(steps) ? steps : []).filter((s) => s && s.tool === 'get_market_intel' && isObj(s.p))
    .map((s) => briefProviders(s.p, US_PROVIDER_MARKETS.find((m) => m.slug === String((s.args && s.args.market) || ''))?.label || ''))
    .filter(Boolean);
  if (!briefs.length) return null;
  const dated = (b) => `DC Hub market brief${b.as_of ? `, as of ${b.as_of}` : ''}`;
  const heldText = (b) => {
    const also = [b.count_withheld ? 'facility count' : '', b.mw_withheld ? 'MW' : ''].filter(Boolean);
    // 5.91 (Grok 2026-12-06): "ranked": the preview rows may still name operators, and "the provider list is withheld"
    // followed by those names read as a contradiction.
    const what = ['ranked provider list', ...also];
    const list = what.length > 2 ? `${what.slice(0, -1).join(', ')} and ${what[what.length - 1]}` : what.join(' and ');
    return `${b.where ? `${b.where}: the` : 'The'} ${list} ${what.length > 1 ? 'are' : 'is'} withheld at this access level (${dated(b)})`;
  };
  const basis = 'facilities on record, all stages';
  if (briefs.length === 1) {
    const b = briefs[0];
    const text = b.withheld ? `${heldText(b)}.`
      : `Colocation providers in ${b.where || 'this market'} with the most facilities on record: ${b.names.join(', ')} (${basis}; ${dated(b)}).`;
    return { text, as_of: b.as_of, markets: [b.where].filter(Boolean), withheld: b.withheld };
  }
  const shown = briefs.filter((b) => !b.withheld);
  const days = [...new Set(briefs.map((b) => b.as_of).filter(Boolean))];
  const parts = shown.map((b) => `${b.where}: ${b.names.slice(0, 3).join(', ')}`);
  const heldOnes = briefs.filter((b) => b.withheld).map(heldText);
  const text = (parts.length
    ? `Colocation providers with the most facilities on record in ${shown.length} large US markets (DC Hub has no national ranking): ${parts.join('; ')} (${basis}; DC Hub market briefs${days.length === 1 ? `, as of ${days[0]}` : ''}).`
    : '') + (heldOnes.length ? ` ${heldOnes.join('. ')}.` : '');
  return { text: text.trim(), as_of: days.length === 1 ? days[0] : null, markets: briefs.map((b) => b.where).filter(Boolean), withheld: !parts.length };
}
