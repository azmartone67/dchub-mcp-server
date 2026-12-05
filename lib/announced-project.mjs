// announced-project.mjs: a project asked for by company and place, in the words people use (2026-12-04).
//
// WHY. Owner: "anything that has been announced needs to be searchable". The name lookup found these projects, but the
// plan reached it only for a few phrasings (lib/plan-entities.mjs namedCampus). "Status of Microsoft Alviso" read M&A
// deals, "NorthMark Strategies Spartanburg" ran discover_tools, "Tell me about the ECL data center in Santa Clara" got a
// market outlook, and "Who is building a data center in Ector County Texas?" listed operating sites across Texas.
//
// WHAT. announcedProject(text): { name, state, market } for one company at one place, so the plan reads the record by
// name. projectsAtPlace(text): the place of a "who is building ..." question, so the pipeline is read there. A question
// with no company word left once its market, state and generic words are taken out keeps its plan. Pure; never throws.
// Kill switch DCHUB_ANNOUNCED_PROJECT=0.
import { campusPlace } from './plan-entities.mjs';
import { matchDcpiMarket, dcpiMarketBySlug, usStateCode } from './dcpi-market-match.mjs';

const on = (env) => !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_ANNOUNCED_PROJECT) || '').trim());
const W = String.raw`[A-Z][A-Za-z0-9&.'’À-ɏ-]*`;
const NAME = `(${W}(?:\\s*,?\\s+${W}){0,5})`;
const DC = String.raw`(?:(?:ai|AI|new|hyperscale)\s+)?(?:[Dd]ata\s*[Cc]ent(?:er|re)|[Cc]ampus)`;
const END = String.raw`\s*[?.!]*$`;
// [shape, does it say outright that it is about one project (else it only fills in for a plan with no better reading)]
const SHAPES = [
  [new RegExp(`^(?:[Ww]hat(?:'s|’s| is)\\s+the\\s+)?[Ss]tatus\\s+(?:of|on)\\s+(?:the\\s+)?${NAME}(?:\\s+${DC})?(?:\\s+in\\s+${NAME})?${END}`), true],
  [new RegExp(`^${NAME}(?:\\s+${DC})?\\s+(?:[Ss]tatus|[Uu]pdate|[Nn]ews)${END}`), true],
  [new RegExp(`^(?:[Tt]ell me about|[Ww]hat is|[Ww]hat do you know about)\\s+(?:the\\s+)?${NAME}\\s+${DC}(?:\\s+(?:in|near|at)\\s+${NAME})?${END}`), true],
  [new RegExp(`^(?:[Ii]s|[Hh]as|[Ww]hen will)\\s+${NAME}\\s+(?:building|planning|developing|announced|proposed|build|open)\\s+(?:a|an|its|the)\\s+${DC}\\s+(?:in|near|at)\\s+${NAME}${END}`), true],
  [new RegExp(`^${NAME}\\s+${DC}(?:\\s+in\\s+${NAME})?${END}`), false],
  [new RegExp(`^${NAME}${END}`), false],
];
// Words that make a topic, not a company.
const TOPIC = new Set(('ai data center centers centre centres datacenter campus power grid land fiber gas water energy electric electricity queue interconnection price prices cost costs '
  + 'market markets capacity colocation colo hyperscale site sites map report rank ranking top best largest biggest cheapest fastest new latest news status update pipeline projects '
  + 'project construction tax incentive incentives permit permits permitting zoning moratorium county parish city metro area region north south east west northern southern eastern western central '
  + 'the a an in of for and or to at on near how what where which when who is are can show list find compare search give tell me pjm ercot miso caiso spp nyiso isone iso ne tva bpa ieso aeso '
  + 'hub air valley bay area henry parish dcpi dcgi mw gw kw us usa eu uk europe asia api mcp key dc hub nuclear solar wind smr ppa ppas deals deal transactions operators operator providers provider companies company').split(' '));

const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The words of a name that are no state, tracked market or topic: what is left can be a company or a small town. */
function ownWords(name) {
  let t = norm(name);
  const hit = matchDcpiMarket(name);
  if (hit) for (const v of [hit.name, hit.slug]) { const m = norm(v); if (m) t = ` ${t} `.replace(` ${m} `, ' ').trim(); }
  const w = t.split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < w.length; i += 1) {
    if (w[i + 1] && usStateCode(`${w[i]} ${w[i + 1]}`)) { i += 1; continue; }
    if (usStateCode(w[i]) || TOPIC.has(w[i])) continue;
    out.push(w[i]);
  }
  return out;
}

/** { name, state?, market, sure } for one company at one place, else null. */
export function announcedProject(text, env = process.env) {
  try {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!on(env) || !t || t.length > 140 || /\d\s*(?:mw|gw|kw)\b/i.test(t)) return null;
    for (const [re, sure] of SHAPES) {
      const m = re.exec(t);
      if (!m) continue;
      const name = [m[1], m[2]].filter(Boolean).join(' ').replace(/,/g, ' ').replace(/\s+/g, ' ').replace(/\s+(?:Data\s*Cent(?:er|re)|Campus)$/i, '').trim();
      // The first word is the company's: "Ashburn Virginia data center" and "Texas Grid" have none.
      const own = ownWords(name);
      if (!own.length || norm(name).split(' ')[0] !== own[0] || norm(name).split(' ').length < 2
        || /^(?:county|parish|valley|bay)$/.test(norm(name).split(' ')[1])) return null;
      // The market's verdict is read only when the question names the state: "Serverfarm Clarksville" is in Arkansas,
      // and the tracked Clarksville is in Tennessee.
      const place = campusPlace(t);
      const hit = place.state ? matchDcpiMarket(name) : null;
      const rec = hit && hit.slug ? (dcpiMarketBySlug(hit.slug) || hit) : null;
      const st = rec && Array.isArray(rec.states) ? rec.states[0] : null;
      const out = { name, market: rec && st === place.state ? { slug: rec.slug, state: st } : null, sure };
      if (place.state) out.state = place.state;
      return out;
    }
    return null;
  } catch (_e) { return null; }
}

const WHO = /\b[Ww]ho(?:'s|’s|\s+is|\s+are)\s+(?:building|developing|planning|constructing)\b/;
/** The place of "Who is building a data center in Ector County, Texas?": { place, state } (place null: state or tracked market), else null. */
export function projectsAtPlace(text, env = process.env) {
  try {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!on(env) || t.length > 200 || !WHO.test(t) || !/\bdata\s*cent(?:er|re)s?\b|\bcampus(?:es)?\b/i.test(t)) return null;
    const m = new RegExp(`\\b(?:in|near|around)\\s+(?:the\\s+)?${NAME}${END}`).exec(t);
    if (!m) return null;
    const { state } = campusPlace(t);
    if (matchDcpiMarket(m[1])) return { place: null, state };
    const w = m[1].replace(/,/g, ' ').split(/\s+/).filter(Boolean);
    while (w.length && (usStateCode(w[w.length - 1]) || (w.length > 1 && usStateCode(w.slice(-2).join(' '))))) w.splice(usStateCode(w[w.length - 1]) ? -1 : -2);
    return { place: w.length ? w.join(' ') : null, state };
  } catch (_e) { return null; }
}
