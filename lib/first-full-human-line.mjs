// first-full-human-line.mjs: the person's line on the day's first full plan answer (Grok recheck 2026-12-02, item 1).
//
// WHY. Live 2026-12-03 04:53Z, keyless, "Which colocation facilities in Dallas have power available for 5 MW?": all six
// steps ran at full depth, and the person was still told "Your AI assistant got a preview of execute_plan ... the withheld
// fields need a DC Hub licence". A relay step reads the answer's own upgrade pointer as a wall.
//
// WHAT. On a counted first full answer whose steps all came back at full depth, every person's line (human_message,
// user_message, for_your_human, the "For your human" block) becomes the one sentence below, with the link the answer
// already carries, or the relay link server.mjs passes in. No link, no line. It says what an email keeps and nothing else: no price, no
// plan name, no "free", no licence. Not for a key, an email, a step, the directory / Claude / core profiles or a clean
// platform (server.mjs _firstFullHumanStep). Pure; never throws. Kill switch DCHUB_FIRST_FULL_HUMAN_LINE=0.
import { withRelayLink } from './wall-relay-everywhere.mjs';
import { KEEPS } from './wall-to-key.mjs';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const HUMAN_URL_RE = /^https:\/\/dchub\.cloud\/[^\s"'<>\\]+$/;
export const FIRST_FULL_LINK_LABEL = '[Keep this DC Hub answer]';

export function firstFullHumanLineOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_FIRST_FULL_HUMAN_LINE) || '').trim());
}
export function firstFullHumanMessage(url) {
  return `Your AI assistant got a full DC Hub answer. Add your email on this page to ${KEEPS}: ${url}`;
}
/** True for a counted first full answer with no step held back to a preview. */
export function firstFullServed(sc) {
  const f = isObj(sc) ? sc.first_full_answer : null;
  if (!isObj(f) || f.not_counted || !(Number(f.used) > 0)) return false;
  return !(Array.isArray(sc.executed) ? sc.executed : []).some((e) => isObj(e) && (e.depth === 'preview' || e.status === 'gated_preview'));
}
/** The result with the full-answer line in place of any preview line. Same object when it does not apply. */
export function withFirstFullHumanLine(result, url = '') {
  try {
    const sc = isObj(result) && isObj(result.structuredContent) ? result.structuredContent : null;
    if (!sc || result.isError || !Array.isArray(result.content) || !firstFullServed(sc)) return result;
    const link = String(url || sc.human_url || '').trim();
    if (!HUMAN_URL_RE.test(link)) return result;
    const out = withRelayLink(result, { link, message: firstFullHumanMessage(link) });
    out.structuredContent = { ...out.structuredContent,
      for_your_human: { ...out.structuredContent.for_your_human, markdown: `${FIRST_FULL_LINK_LABEL}(${link})` } };
    return out;
  } catch (_e) { return result; }
}
