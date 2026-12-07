// Grok QA 2026-12-07 (P2): execute_plan "150 MW near Salt Lake City within 24 months" said the site was "within the
// 24-month deadline" and never mentioned the Salt Lake City 180-day data-center moratorium, although its own
// analyze_site step (at the town point) carried it in site_context.permitting.moratorium. A plan whose steps found an
// enacted moratorium covering the site (analyze_site) or a returned area (find_sites, site grain since be 2026-12-07)
// now says so as a timeline risk, with its start, its end when the record states a length, and its source.
// Pure: no I/O. The record is analyze_site's, read with analyze_site's own rule; this file never decides coverage.

const str = (x) => (typeof x === 'string' ? x.trim() : '');

/** The moratorium a step result carries, or null. analyze_site: site_context.permitting.moratorium (or the
 *  land-power community.moratorium); find_sites: the first candidate whose moratorium applies. */
export function stepMoratorium(tool, p) {
  if (!p || typeof p !== 'object') return null;
  if (tool === 'analyze_site' || tool === 'get_site_context') {
    const sc = p.site_context && typeof p.site_context === 'object' ? p.site_context : p;
    const m = (sc.permitting && sc.permitting.moratorium) || (p.community && p.community.moratorium) || null;
    return m && typeof m === 'object' && str(m.jurisdiction) ? { ...m, via: tool } : null;
  }
  if (tool === 'find_sites') {
    const rows = Array.isArray(p.candidates) ? p.candidates : [];
    const hits = rows.filter((c) => c && c.moratorium && c.moratorium.applies === true && str(c.moratorium.jurisdiction));
    if (!hits.length) return null;
    return { ...hits[0].moratorium, via: tool, candidates_covered: hits.length, candidates_total: rows.length };
  }
  return null;
}

/** Length of the pause from the record's own words ("180-day", "one-year", "6-month"), as {days} or {months}, or null. */
export function moratoriumLength(text) {
  const t = str(text).toLowerCase();
  let m = /\b(\d{1,4})[-\s]day\b/.exec(t);
  if (m) return { days: Number(m[1]) };
  m = /\b(\d{1,2})[-\s]month\b/.exec(t);
  if (m) return { months: Number(m[1]) };
  const words = { one: 1, two: 2, three: 3 };
  m = /\b(one|two|three|\d)[-\s]year\b/.exec(t);
  if (m) return { months: 12 * (words[m[1]] || Number(m[1])) };
  return null;
}

/** "2026-11" or "2026-11-17" + length -> the end as said: "2027-05-16", or "about 2027-05" when only a month is known. */
export function moratoriumEnd(effective, len) {
  const e = str(effective);
  const mm = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(e);
  if (!mm || !len) return null;
  const y = Number(mm[1]); const mo = Number(mm[2]) - 1; const d = mm[3] ? Number(mm[3]) : 15;   // month only: mid-month, so "about" is off by at most ~2 weeks
  const start = new Date(Date.UTC(y, mo, d));
  if (len.days != null) start.setUTCDate(start.getUTCDate() + len.days);
  else start.setUTCMonth(start.getUTCMonth() + len.months);
  const iso = start.toISOString().slice(0, 10);
  return mm[3] ? iso : `about ${iso.slice(0, 7)}`;
}

/** The moratorium the plan's steps found, or null. analyze_site (the site itself) wins over a find_sites area. */
export function planMoratorium(steps) {
  const found = (Array.isArray(steps) ? steps : []).map((s) => s && stepMoratorium(s.tool, s.p)).filter(Boolean);
  return found.find((m) => m.via !== 'find_sites') || found[0] || null;
}

/** The timeline risk line, or null. `deadline` is the months asked (or null). */
export function moratoriumRiskLine(m, deadline = null) {
  if (!m) return null;
  const where = str(m.jurisdiction);
  const len = moratoriumLength(`${str(m.title)} ${str(m.detail)}`);
  const start = str(m.effective_date).slice(0, 10);
  const end = moratoriumEnd(start, len);
  const what = len ? (len.days != null ? `${len.days}-day ` : `${len.months}-month `) : '';
  const scope = m.scope === 'statewide' ? ' statewide' : '';
  const span = start ? `, effective ${start}${end ? `, running to ${end}` : ', end date not stated in the record'}` : ', start date not on record';
  const areas = m.via === 'find_sites' && m.candidates_total
    ? ` It covers ${m.candidates_covered} of the ${m.candidates_total} areas returned.` : '';
  const dl = deadline ? ` It counts against the ${deadline}-month deadline: new data-center approvals there wait until it ends or is lifted.`
    : ' New data-center approvals there wait until it ends or is lifted.';
  const src = str(m.source_url) ? ` (source: ${str(m.source_url)})` : '';
  return `Timeline risk: ${where} has an enacted${scope} ${what}data-center moratorium${span}${src}.${areas}${dl}`;
}

/** The short form the headline carries: who, how long, from and to, the source's host. The full line (deadline clause,
 *  source URL) goes in evidence and facts. */
export function moratoriumShortLine(m, deadline = null) {
  if (!m) return null;
  const len = moratoriumLength(`${str(m.title)} ${str(m.detail)}`);
  const start = str(m.effective_date).slice(0, 10);
  const end = moratoriumEnd(start, len);
  const what = len ? (len.days != null ? `${len.days}-day ` : `${len.months}-month `) : '';
  const scope = m.scope === 'statewide' ? ' statewide' : '';
  let host = '';
  try { host = str(m.source_url) ? new URL(str(m.source_url)).hostname.replace(/^www\./, '') : ''; } catch (_e) { host = ''; }
  const span = start ? ` from ${start}${end ? ` to ${end}` : ''}` : '';
  const dl = deadline ? `, inside the ${deadline}-month window` : '';
  return `Timeline risk: ${str(m.jurisdiction)} has an enacted${scope} ${what}data-center moratorium${span}${dl}${host ? ` (${host})` : ''}.`;
}

/** The short risk right after the headline's first sentence (the verdict), so a 600-character lead keeps it ahead of
 *  any deadline sentence it qualifies. */
export function placeAfterLead(headline, line) {
  const m = /^.*?[.)]\.?(?=\s)/.exec(headline);
  if (!m) return `${headline} ${line}`.trim();
  const at = m[0].length;
  return `${headline.slice(0, at)} ${line}${headline.slice(at)}`.trim();
}

/** Adds the risk to a built intent_answer (headline, evidence, facts, timeline_risks). Returns the answer unchanged
 *  when no step found a moratorium. */
export function withMoratoriumRisk(answer, steps, deadline = null) {
  if (!answer || typeof answer !== 'object') return answer;
  const m = planMoratorium(steps);
  const line = moratoriumRiskLine(m, deadline);
  if (!line) return answer;
  const fact = { tool: m.via, as_of: str(m.effective_date).slice(0, 10) || null, entity: str(m.jurisdiction), text: line };
  // A site screen that already leads with this jurisdiction's moratorium (lib/site-screen-facts.mjs) is not told twice.
  const said = new RegExp(`${str(m.jurisdiction).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^.]*moratorium`, 'i').test(str(answer.headline));
  return {
    ...answer,
    headline: said ? answer.headline : placeAfterLead(str(answer.headline), moratoriumShortLine(m, deadline)),
    evidence: [line, ...(Array.isArray(answer.evidence) ? answer.evidence : [])],
    facts: [fact, ...(Array.isArray(answer.facts) ? answer.facts : [])],
    timeline_risks: [{ kind: 'moratorium', jurisdiction: str(m.jurisdiction), scope: m.scope || null,
      start: str(m.effective_date).slice(0, 10) || null,
      end: moratoriumEnd(str(m.effective_date), moratoriumLength(`${str(m.title)} ${str(m.detail)}`)),
      source_url: str(m.source_url) || null, from_tool: m.via }],
  };
}
