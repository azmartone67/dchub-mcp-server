// site-scope-guide.mjs -- a siting answer whose site-level verdict and market-level DCPI verdict differ says both scopes.
//
// WHY. Grok buildability head-to-head 2026-12-08 item 9: an Ashburn point read "site verdict BUILD on power" in the
// headline while answer_guide said "LEAD WITH THE VERDICT — this run returned: Ashburn: AVOID", with no line saying the
// two verdicts read different things. An agent could report either one as "the" verdict.
//
// RULE. When intent_answer.verdict is site-scoped (scope 'site') and the guide leads with a market verdict that differs
// from it, the guide opens with one sentence naming both scopes and saying which to lead with: the market DCPI verdict
// (the guide's existing rule), with the site-level verdict as the second sentence, never dropped. Same verdicts, no
// site-scoped verdict, or no market lead: the guide is returned unchanged. Pure; nothing here throws.

const VERDICTS = new Set(['BUILD', 'CAUTION', 'AVOID']);
const LEAD = /LEAD WITH THE VERDICT — this run returned: ([^]*?)\. State that first,/;

export function siteScopeGuide(ia, guide) {
  try {
    if (typeof guide !== 'string' || !ia || typeof ia !== 'object') return guide;
    const v = ia.verdict && typeof ia.verdict === 'object' ? ia.verdict : null;
    const siteV = v && v.scope === 'site' && typeof v.value === 'string' ? v.value.trim().toUpperCase() : null;
    if (!siteV || !VERDICTS.has(siteV)) return guide;
    const m = guide.match(LEAD);
    if (!m) return guide;
    // "Ashburn: AVOID · Dallas: CAUTION (43.9)": the first led market and its verdict.
    const first = m[1].split(' · ')[0];
    const mm = first.match(/^(?:(.+?): )?(BUILD|CAUTION|AVOID)\b/);
    if (!mm || mm[2] === siteV) return guide;
    const market = mm[1] ? mm[1].trim() : 'the market';
    const where = typeof v.subject === 'string' && v.subject.trim() ? ` at ${v.subject.trim()}` : '';
    // ONE sentence that names the market: the keyless DCPI-hold scrub (lib/dcpi-hold-verdicts.mjs scrubText) works by
    // sentence and clause, so a held market's verdict must never sit in a later sentence that does not name the market.
    const line = `TWO SCOPES — site-level ${siteV} on power infrastructure${where}; market-level ${mm[2]} on the `
      + `${market} Data Center Power Index (DCPI), so lead with the market-level verdict, then the site-level one, and `
      + `never report either alone as "the verdict". `;
    return line + guide;
  } catch (_e) { return guide; }
}
