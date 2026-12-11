// soft-paid-line.mjs -- the soft paid line after a free key's monthly full site reports are spent
// (owner 2026-12-10 "Yes, ship it", reworded 2026-12-11 "Reword to monthly runs": the free allowance is
// the month's full site reports, not one answer).
//
// WHAT. The answer that comes back as the preview because the key's free monthly analyze_site runs are
// used (server.mjs _withLpFreeRunsSpent, structuredContent.free_monthly_runs.reason
// 'free_monthly_limit_reached') carries, as its human-visible line:
//   "You've used this month's free full site reports. More depth on this land and site answer is on a
//    paid DC Hub licence. Open this to continue: https://dchub.cloud/u/<id>"
// The link is the answer's own human_url, added where the "Full report:" line went (server.mjs
// _spentCapLinkLineStep); lib/short-wall-link.mjs then makes every copy of it the /u/ link, so the line and
// human_url are one link. No link on the answer (profiles whose
// wall copy strips links, a failed mint) -> the line ends after "licence.". No price, no plan name.
// Gating, allowances and the preview itself are unchanged.
// Kill switch DCHUB_SOFT_PAID_LINE=0 restores the old "You've used your N full site analyses" line.

export const SOFT_PAID_LINE = "You've used this month's free full site reports. "
  + 'More depth on this land and site answer is on a paid DC Hub licence.';
const LINK_RE = /^https:\/\/dchub\.cloud\/(?:u\/[2-9a-hj-km-np-z]{6}|upgrade\/h\/[A-Za-z0-9_.-]+(?:\?[A-Za-z0-9_=&.-]{0,300})?)$/;

export function softPaidLineOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_SOFT_PAID_LINE) || '').trim());
}

// Appends " Open this to continue: <url>" to the soft paid line (text block and
// free_monthly_runs.message_for_user) and moves the line last. url is the answer's own relay link, as
// server.mjs _spentCapLinkLineStep reads it from human_url; the /u/ short-link step then rewrites every copy of
// it. Pure; never throws; a result without the line (or with no usable link) is returned as is.
export function withSoftPaidLink(result, url) {
  try {
    if (!result || typeof result !== 'object') return result;
    const sc = result.structuredContent;
    const fmr = sc && sc.free_monthly_runs;
    if (!fmr || fmr.reason !== 'free_monthly_limit_reached') return result;
    if (typeof url !== 'string' || !LINK_RE.test(url)) return result;
    const full = SOFT_PAID_LINE + ' Open this to continue: ' + url;
    if (!Array.isArray(result.content)) return result;
    const i = result.content.findIndex((b) => b && b.type === 'text' && b.text === SOFT_PAID_LINE);
    if (i < 0) return result;
    // Moved to the end: the line with the link is the last thing an agent reads, in place of the
    // "Full report:" line, so the answer still carries one link line, not two.
    const content = [...result.content.slice(0, i), ...result.content.slice(i + 1), { ...result.content[i], text: full }];
    const out = { ...result, content };
    out.structuredContent = { ...sc, free_monthly_runs: { ...fmr,
      message_for_user: fmr.message_for_user === SOFT_PAID_LINE ? full : fmr.message_for_user } };
    return out;
  } catch (_) { return result; }
}
