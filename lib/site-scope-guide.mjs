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

// Grok buildability h2h recheck 2026-12-09 item 10 (b3): a siting ask with a street address geocoded it and read the
// site at the matched point, but only the hazard answer said which address the geocoder matched. A siting answer now
// carries intent_answer.matched_address and names it beside the point in its headline. Pure; the answer is returned
// unchanged when no geocoded address label is given, it is not a siting answer, or it already names one.
// Kill: DCHUB_SITING_MATCHED_ADDRESS=0.
export function withMatchedAddress(ia, place, env = process.env) {
  try {
    if (/^(0|false|no|off)$/i.test(String((env && env.DCHUB_SITING_MATCHED_ADDRESS) || ''))) return ia;
    if (!ia || typeof ia !== 'object' || ia.kind !== 'siting' || ia.matched_address) return ia;
    const label = place && typeof place.label === 'string' ? place.label.replace(/\s+/g, ' ').trim().slice(0, 160) : '';
    if (!label) return ia;
    const out = { ...ia, matched_address: label };
    const lat = Number(place.lat), lon = Number(place.lon);
    if (typeof ia.headline === 'string' && Number.isFinite(lat) && Number.isFinite(lon)) {
      const pt = `${lat}, ${lon}`;
      const i = ia.headline.indexOf(`at ${pt}`);
      if (i >= 0 && !ia.headline.includes(label)) {
        out.headline = `${ia.headline.slice(0, i)}at ${label} (matched address; ${pt})${ia.headline.slice(i + 3 + pt.length)}`;
      }
    }
    return out;
  } catch (_e) { return ia; }
}

// Grok 2026-12-09 b3 item 10 follow-up: on plain /mcp a keyless site screen of a street address got no intent_answer
// at all (every site step came back held at preview depth, so no composer produced one), and so no matched_address,
// while the address WAS geocoded. When no answer was composed, a located address and held site steps give a short
// siting answer that names the matched address, says the site reads came back at preview depth, and names them. It
// invents no figure and no verdict. Pure; null when there is no located address or no held site step.
const SITE_TOOLS = new Set(['analyze_site', 'get_composite_site_score', 'get_infrastructure', 'get_disaster_risk',
  'get_water_risk', 'get_permitting_intel', 'analyze_parcel', 'get_fiber_readiness', 'get_site_context']);
export function heldSiteAnswer(ia, place, executed, env = process.env) {
  try {
    if (ia) return ia;
    if (/^(0|false|no|off)$/i.test(String((env && env.DCHUB_SITING_MATCHED_ADDRESS) || ''))) return ia;
    const label = place && typeof place.label === 'string' ? place.label.replace(/\s+/g, ' ').trim().slice(0, 160) : '';
    if (!label) return ia;
    const steps = Array.isArray(executed) ? executed.filter((e) => e && SITE_TOOLS.has(e.tool)) : [];
    const held = [...new Set(steps.filter((e) => e.status === 'gated_preview').map((e) => e.tool))];
    if (!held.length) return ia;
    const failed = [...new Set(steps.filter((e) => e.status === 'failed' || e.status === 'timed_out').map((e) => e.tool))];
    const lat = Number(place.lat), lon = Number(place.lon);
    const pt = Number.isFinite(lat) && Number.isFinite(lon) ? `; ${lat}, ${lon}` : '';
    return {
      kind: 'siting', requested_mw: null, geography: label, matched_address: label,
      headline: `Site screen at ${label} (matched address${pt}): the site reads came back at preview depth (${held.join(', ')}), so no site-level figure or verdict is given here.`,
      verdict: null, evidence: [],
      not_established: [`No site-level figure or verdict: ${held.join(', ')} came back at preview depth for this caller.`,
        ...(failed.length ? [`${failed.join(', ')} returned no result in this run.`] : [])],
      as_of: null, relay: null, source: null,
    };
  } catch (_e) { return ia; }
}
