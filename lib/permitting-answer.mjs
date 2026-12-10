// permitting-answer.mjs -- planner 5.42: the permitting class (moratoriums, land-use / zoning restrictions,
// data-center bills) and its answer.
//
// WHY. Grok's LAND head-to-head (2026-11-18, L3 11/30 vs 24): "Which US states, counties or cities have data center
// moratoriums or restrictive land-use rules right now?" matched no class and ran discover_tools alone, while
// get_permitting_intel class=moratorium held 54 published records. get_permitting_intel was reached only as a tail
// step of site_analysis.
//
// WHAT.
//   * permittingAsk(text): 'strong' for a moratorium or a ban on data centers, 'weak' for zoning / land-use /
//     ordinance / bill wording that also names data centers, else null. An air-permit ask is never this class.
//   * permittingSequence(state): get_permitting_intel class=moratorium, class=legislation and class=zoning, one wave,
//     each held to the state when the question named one.
//   * buildPermittingAnswer: "N moratorium records on record (DC Hub permitting intel)" with up to five jurisdictions,
//     the most recent by their own source date (as_of; an undated row is not ranked, 5.46), then the zoning count and the bill-status line. A bill feed that is not loaded is said as
//     not loaded, never as zero bills.
// Pure; nothing here throws.

import { publicFact } from './plan-step-facts.mjs';

const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const one = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 10) : null);
const fmt = (n) => n.toLocaleString('en-US');

const STRONG_RE = /\bmoratori(?:um|ums|a)\b|\bbans?\s+on\s+(?:new\s+)?data[\s-]*cent/i;
// 5.62 (Grok answer-quality note 2026-11-23, P5): "permitting constraints / restrictions" on data centers is the same
// ask as land-use or zoning wording; it fell to discover_tools alone.
// dec-morat (2026-12-01): "rezoning votes" is zoning wording ("\bzoning\b" missed it inside "rezoning").
const WEAK_RE = /\bland[\s-]?use\b|\bzoning\b|\brezon(?:ing|ings|e|ed|es)\b|\bordinances?\b|\bbills?\b|\blegislation\b|\bstatutes?\b|\bpermitting\s+(?:constraints?|restrictions?|rules?|limits?|hurdles?|barriers?|risks?|issues?|climate|landscape)\b|\brestrictions?\s+on\s+(?:new\s+)?data[\s-]*cent/i;
const DC_RE = /\bdata[\s-]*cent(?:er|re)s?\b/i;
const AIR_RE = /\bair[\s-]?(?:quality\s+)?permit|\bnon-?attainment\b/i;

/** 'strong' | 'weak' | null for a permitting ask. */
export function permittingAsk(text) {
  const t = String(text || '').slice(0, 1000);
  if (AIR_RE.test(t)) return null;
  if (STRONG_RE.test(t)) return 'strong';
  if (WEAK_RE.test(t) && DC_RE.test(t)) return 'weak';
  return null;
}

// dec-morat (2026-12-01): a zoning / rezoning vote ask. DC Hub holds no vote records as such; the answer says so, and reads
// the dated local reports (class=local_sentiment: votes, approvals, denials and opposition reported in local news).
const VOTE_RE = /\brezon(?:ing|ings|e|ed|es)\b|\bzoning\s+(?:votes?|hearings?|decisions?|approvals?|changes?|cases?|applications?)\b|\b(?:votes?|voted|voting)\b[^.?!]{0,60}\bzon(?:ing|ed|e)\b|\bzon(?:ing|ed|e)\b[^.?!]{0,60}\b(?:votes?|voted|voting)\b/i;
export function zoningVoteAsk(text) { return VOTE_RE.test(String(text || '').slice(0, 1000)); }

export function permittingSequence(state, opts = {}) {
  const st = typeof state === 'string' && /^[A-Z]{2}$/.test(state) ? state : null;
  const where = st ? ` in ${st}` : ' across the US';
  const args = (cls) => (st ? { class: cls, state: st } : { class: cls });
  return [
    { step: 1, tool: 'get_permitting_intel', depends_on: [], estimated_calls: 1,
      why: `Published data-center moratorium records${where}: jurisdiction, stage (enacted, proposed, speculative), scope and source.`,
      args_hint: args('moratorium') },
    { step: 2, tool: 'get_permitting_intel', depends_on: [], estimated_calls: 1,
      why: `Data-center bill status${where}: stage, last and next action, effective date. Says plainly when the bill feed is not loaded.`,
      args_hint: args('legislation') },
    { step: 3, tool: 'get_permitting_intel', depends_on: [], estimated_calls: 1,
      why: `Published zoning restrictions on data centers${where}.`,
      args_hint: args('zoning') },
  ].concat(opts && opts.votes ? [
    { step: 4, tool: 'get_permitting_intel', depends_on: [], estimated_calls: 1,
      why: `Dated local reports${where} (votes, approvals, denials and opposition reported in local news), the nearest DC Hub holds to zoning-vote events.`,
      args_hint: args('local_sentiment') },
  ] : []);
}

function parsed(v) {
  if (isObj(v)) return v;
  if (typeof v === 'string') { try { const o = JSON.parse(v); return isObj(o) ? o : null; } catch (_e) { return null; } }
  return null;
}

// 5.48 (Grok daily 2026-11-19, item 2): "most recent" is ranked by the record's own source date (as_of) alone. It
// was ranked by effective date, then as_of, then updated_at, and a bulk load stamps updated_at on every row at once,
// so "Most recent" listed rows dated by the load (2026-10-24). A row with no as_of, or as_of_basis "unknown" (the
// backend's mark for an undated row), is not ranked at all.
function sourceDate(r) {
  if (one(r.as_of_basis).toLowerCase() === 'unknown') return null;
  return day(r.as_of);
}

function rowText(r) {
  const j = one(r.jurisdiction) || one(r.title) || 'an unnamed jurisdiction';
  const st = one(r.state);
  const stage = one(r.stage);
  const sd = sourceDate(r);
  const inner = [stage, sd ? `as of ${sd}` : 'undated'].filter(Boolean).join(', ');
  return `${j}${st && !j.endsWith(`, ${st}`) ? `, ${st}` : ''} (${inner})`;
}
const srcUrl = (r) => (/^https?:\/\//i.test(one(r && r.source_url)) ? one(r.source_url) : '');
// dec-morat (2026-12-01): every row the lead lists carries its own source link, not only the jurisdiction named.
const rowLead = (r) => `${rowText(r)}${srcUrl(r) ? ` ${srcUrl(r)}` : ''}`;

// dec-morat (2026-12-01): one record shape per moratorium / zoning / local-report row. Every field maps from the backend
// row or is null; nothing is inferred beyond what the row says. level comes from the jurisdiction's own name (County,
// Parish, Township, City) or the row's statewide scope, else null; source_type from the source URL's host.
const LEVEL_RES = [[/\(statewide\)$/i, 'state'], [/\b(?:County|Parish)$/i, 'county'], [/\bTownship$/i, 'township'],
  [/^City of\b|\bCity$/i, 'city']];
function jurisdictionLevel(r) {
  if (one(r.scope).toLowerCase() === 'statewide') return 'state';
  const j = one(r.jurisdiction);
  for (const [re, lv] of LEVEL_RES) if (re.test(j)) return lv;
  return null;
}
function sourceType(u) {
  if (!u) return null;
  let host = '';
  try { host = new URL(u).hostname.toLowerCase(); } catch (_e) { return null; }
  if (host === 'news.google.com') return 'news_redirect';
  if (/(?:^|\.)gov$|\.gov\.[a-z]{2}$|(?:^|\.)(?:state|co|ci|city|county|town|twp)\.[a-z]{2}\.us$/.test(host)) return 'government_page';
  return 'article';
}
// effective_date as the backend states it: a full day or a month (YYYY-MM), never padded to a day.
const effDate = (v) => { const m = /^\d{4}-\d{2}(?:-\d{2})?/.exec(typeof v === 'string' ? v.trim() : ''); return m ? m[0] : null; };
const ACTION_RE = /\b(?:voted|votes|approved|approves|adopted|adopts|passed|passes|enacted|denied|rejected|tabled)\b[^.;]{0,60}?\bon\s+(\d{4}-\d{2}-\d{2})\b/i;
function actionDate(r) { const m = ACTION_RE.exec(one(r && r.detail)); return m ? m[1] : null; }
export function permittingRecord(r) {
  if (!isObj(r)) return null;
  const name = one(r.jurisdiction).replace(/\s*\(statewide\)$/i, '') || null;
  const u = srcUrl(r) || null;
  const scope = one(r.detail) || null;
  return {
    jurisdiction: { name, level: jurisdictionLevel(r), state: one(r.state) || null },
    kind: one(r.class) || null,
    status: one(r.stage) || one(r.stance) || null,
    status_basis: one(r.stage) ? 'stage' : one(r.stance) ? 'stance' : null,
    // A date the row's own detail states beside a vote or approval ("voted 7-1-1 on 2026-11-17"), else null.
    action_date: actionDate(r),
    action_date_basis: actionDate(r) ? 'detail' : null,
    effective_date: effDate(r.effective_date),
    scheduled_end_date: null,
    scope: scope && scope.length > 240 ? scope.slice(0, 239).replace(/\s+\S*$/, '') + '…' : scope,
    scope_extent: one(r.scope) || null,
    title: one(r.title) || null,
    source_url: u,
    source_url_status: one(r.source_url_status) || null,
    source_type: sourceType(u),
    as_of: sourceDate(r),
    as_of_basis: sourceDate(r) ? 'source_publish_date' : 'unknown',
    linked_project: null,
    market_slug: one(r.market_slug) || null,
    id: num(r.id),
  };
}
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// 5.62 (Grok answer-quality note 2026-11-23, P5): the jurisdiction the question named leads the answer. A row whose
// jurisdiction the question names is listed first with its stage, source date and source link; when the question names
// a county no record matches, the answer says so with the date, and never invents a record or an effective date.
const COUNTY_RE = /\b((?:[A-Z][A-Za-z'.-]+\s+){0,2}[A-Z][A-Za-z'.-]+)\s+(County|Parish|Township)\b/g;
const LEAD_WORD_RE = /^(?:in|of|for|near|around|and|or|the|is|are|was|does|do|did|has|have|had|can|could|will|would|should|what|which|where|any|any\s+|tell|show|list|check)\s+/i;
const bare = (s) => one(s).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function namedJurisdictions(text, rows) {
  const t = ' ' + bare(text) + ' ';
  const hit = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const j = bare(r && r.jurisdiction);
    if (j && j.length >= 4 && t.includes(' ' + j + ' ')) hit.push(r);
  }
  const asked = [];
  for (const m of String(text || '').slice(0, 1000).matchAll(COUNTY_RE)) {
    // Leading question and function words are not part of the name ("Does Fairfax County", "Is Loudoun County").
    let base = m[1];
    while (LEAD_WORD_RE.test(base)) base = base.replace(LEAD_WORD_RE, '');
    if (!base.trim()) continue;
    const name = `${base.trim()} ${m[2]}`;
    if (!asked.some((a) => bare(a) === bare(name))) asked.push(name);
  }
  return { hit, asked };
}

function namedRowText(r) {
  const j = one(r.jurisdiction) || 'an unnamed jurisdiction';
  const st = one(r.state);
  const parts = [one(r.stage), sourceDate(r) ? `source date ${sourceDate(r)}` : 'no source date on the record',
    day(r.effective_date) ? `effective ${day(r.effective_date)}` : null,
    one(r.source_url) ? `source ${one(r.source_url)}` : null].filter(Boolean);
  return `${j}${st && !j.endsWith(`, ${st}`) ? `, ${st}` : ''}: ${parts.join(', ')}`;
}

export const BILLS_NOT_LOADED = 'Data-center bill status is not loaded in DC Hub yet, so no bill is reported here; that is not a finding of zero bills.';

// Rows of a local-report read held to the jurisdiction the question named (or all, when none was named).
function namedRows(rows, asked, hitNames) {
  const keys = asked.map(bare).concat(hitNames.map(bare)).filter(Boolean);
  if (!keys.length) return rows;
  return rows.filter((r) => { const j = bare(r.jurisdiction); return j && keys.some((k) => k === j || k.startsWith(j + ' ') || j.startsWith(k + ' ')); });
}
const isPreview = (p) => isObj(p) && Object.prototype.hasOwnProperty.call(p, 'count') && p.count === null
  && (isObj(p.page) ? p.page.total == null : true) && Array.isArray(p.records);

// GDL 2026-12-01 item 1: the permitting ingest writes one row per news item, so a jurisdiction can appear twice
// (Loudoun County 2026-11-18 and 2026-09-18 in one VA read). Rows collapse to one per jurisdiction + state before the
// lead is built: the newest-dated row's stage (latest status), the earliest effective date among its enacted rows,
// and every source URL. A row with no jurisdiction is kept on its own.
// Grok LAND 2026-12-09 item 4: one Loudoun pause was listed twice, once per record, because one record files the
// jurisdiction as "Loudoun County, VA" (or with no state field) and the other as "Loudoun County" with state VA. A
// trailing ", <ST>" or ", <state name>" is the state, not part of the name; it fills a missing state. "County" stays
// (Fairfax County and the City of Fairfax are different jurisdictions).
const US_STATE_NAMES = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO',
  connecticut: 'CT', delaware: 'DE', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN',
  iowa: 'IA', kansas: 'KS', kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI',
  minnesota: 'MN', mississippi: 'MS', missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH',
  'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH',
  oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD',
  tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA', 'west virginia': 'WV',
  wisconsin: 'WI', wyoming: 'WY' };
const US_ST_CODES = new Set(Object.values(US_STATE_NAMES));
export const jurKey = (r) => {
  let j = one(r && r.jurisdiction).toLowerCase().trim();
  let st = one(r && r.state).toUpperCase();
  const m = /^(.+?),\s*([a-z][a-z .]*?)\.?$/.exec(j);
  if (m) {
    const tail = m[2].trim();
    const code = tail.length === 2 && US_ST_CODES.has(tail.toUpperCase()) ? tail.toUpperCase() : US_STATE_NAMES[tail] || null;
    if (code && (!st || st === code)) { j = m[1]; st = code; }
  }
  j = j.replace(/^(?:the\s+)?city\s+of\s+/, '').replace(/\s+city$/, '')
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return j ? `${j}|${st}` : null;
};
export function collapseByJurisdiction(rows) {
  const groups = new Map();
  const out = [];
  rows.forEach((r, i) => {
    const k = jurKey(r);
    if (!k) { out.push({ k: null, rows: [r], i }); return; }
    if (!groups.has(k)) { const g = { k, rows: [], i }; groups.set(k, g); out.push(g); }
    groups.get(k).rows.push(r);
  });
  return out.map((g) => {
    if (g.rows.length === 1) return g.rows[0];
    const byDate = g.rows.map((r, i) => ({ r, i, d: sourceDate(r) || '' })).sort((a, b) => b.d.localeCompare(a.d) || a.i - b.i);
    const top = byDate[0].r;
    const eff = g.rows.filter((r) => one(r.stage).toLowerCase() === 'enacted').map((r) => day(r.effective_date)).filter(Boolean).sort();
    const urls = [];
    for (const x of byDate) { const u = srcUrl(x.r); if (u && !urls.includes(u)) urls.push(u); }
    return { ...top, ...(eff.length && one(top.stage).toLowerCase() === 'enacted' ? { effective_date: eff[0] } : {}),
      sources: urls, records_merged: g.rows.length };
  });
}

export function buildPermittingAnswer(ctx, executed, fullByEntry) {
  try {
    if (!ctx || ctx.intent_class !== 'permitting') return null;
    const by = {};
    for (const e of Array.isArray(executed) ? executed : []) {
      if (!e || e.tool !== 'get_permitting_intel' || !(e.status === 'executed' || e.status === 'gated_preview')) continue;
      const p = parsed((fullByEntry && fullByEntry.get && fullByEntry.get(e)) || e.result);
      const cls = one((e.args && e.args.class) || (p && p.class) || '');
      if (p && cls && !by[cls]) by[cls] = { e, p };
    }
    const m = by.moratorium;
    if (!m) return null;
    const st = one((m.e.args && m.e.args.state) || '');
    const where = st ? ` in ${st}` : '';
    const todayDay = new Date().toISOString().slice(0, 10);
    const facts = [];
    const ne = [];
    const rawRows = (Array.isArray(m.p.records) ? m.p.records : []).filter(isObj);
    const rows = collapseByJurisdiction(rawRows);
    const merged = rawRows.length - rows.length;
    // dec-morat (2026-12-01): a preview read carries count null and its first rows only. Its row count is not the
    // number on record (live TX read "3 ... on record" while 4 were published), so it is said as rows shown.
    const preview = isPreview(m.p);
    // 5.77 (Grok 2026-12-03, still open 4): count is the page's rows (100 of 386), so the page's own total is the number on record.
    const pageTotal = isObj(m.p.page) ? num(m.p.page.total) : null;
    const count = preview ? null : Math.max(pageTotal ?? 0, num(m.p.count) ?? rawRows.length);
    // Every record was returned: the lead counts jurisdictions, not news rows (item 1).
    const complete = !preview && count != null && rawRows.length >= count;
    const ranked = rows.map((r, i) => ({ r, i, d: sourceDate(r) })).filter((x) => x.d)
      .sort((a, b) => b.d.localeCompare(a.d) || a.i - b.i)
      .slice(0, 5).map((x) => x.r);
    // Grok fix-all 2026-11-27 item 7: "Most recent by source date" ranks the REPORT. An enacted measure that took
    // effect in the last 30 days (effective_date, only where the record states one) can still fall below five newer
    // reports (Loudoun County's 12-month pause, effective 2026-11-17, sat 6th). Those are named on their own line,
    // dated by effective date, and never duplicate a row already listed.
    const cutoff = new Date(Date.parse(todayDay + 'T00:00:00Z') - 30 * 86400000).toISOString().slice(0, 10);
    const rankedKeys = new Set(ranked.map(jurKey).filter(Boolean));
    const inEffect = rows.filter((r) => one(r.stage).toLowerCase() === 'enacted' && !ranked.includes(r) && !(jurKey(r) && rankedKeys.has(jurKey(r))))
      .map((r, i) => ({ r, i, d: day(r.effective_date) }))
      .filter((x) => x.d && x.d >= cutoff && x.d <= todayDay)
      .sort((a, b) => b.d.localeCompare(a.d) || a.i - b.i).slice(0, 5).map((x) => x.r);
    const effText = (r) => {
      const j = one(r.jurisdiction) || one(r.title) || 'an unnamed jurisdiction';
      const s2 = one(r.state);
      return `${j}${s2 && !j.endsWith(`, ${s2}`) ? `, ${s2}` : ''} (enacted, effective ${day(r.effective_date)})${srcUrl(r) ? ` ${srcUrl(r)}` : ''}`;
    };
    const undated = rows.filter((r) => !sourceDate(r)).length;
    const dates = rows.map(sourceDate).filter(Boolean).sort();
    const newest = dates.length ? dates[dates.length - 1] : null;
    const countWord = (n) => `${fmt(n)} data-center moratorium record${n === 1 ? '' : 's'}`;
    let head;
    let listed = ranked;
    if (!rows.length && !count) {
      head = `No data-center moratorium is published in DC Hub's permitting records${where || ' for the US'}.`;
    } else {
      const shown = preview ? ' shown in this preview (the full count is withheld)'
        : rawRows.length && rawRows.length < count ? ` on record${where} (${rawRows.length} shown)` : ` on record${where}`;
      const tally = {};
      for (const r of rows) { const s = one(r.stage) || 'unstaged'; tally[s] = (tally[s] || 0) + 1; }
      const stages = Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${n} ${s}`).join(', ');
      const lead = complete
        ? `${fmt(rows.length)} jurisdiction${rows.length === 1 ? '' : 's'} with a data-center moratorium record on record${where}${merged ? ` (${fmt(count)} records, ${fmt(merged)} merged as repeat reports of the same jurisdiction)` : ''}`
        : `${countWord(preview ? rawRows.length : count)}${preview ? where : ''}${shown}`;
      head = lead
        + (stages ? `, ${!complete && !preview && rawRows.length < count ? 'of the jurisdictions shown ' : ''}${stages}` : '')
        + ` (DC Hub permitting intel)${ranked.length ? `. Most recent by source date: ${ranked.map(rowLead).join('; ')}` : ''}`
        + (rows.length && !ranked.length ? '. None of the records shown carries a source date, so none is listed as most recent'
          : undated ? ` (${undated} undated record${undated === 1 ? '' : 's'} not ranked)` : '') + '.'
        + (inEffect.length ? ` Enacted and in effect within the last 30 days: ${inEffect.map(effText).join('; ')}.` : '');
      listed = ranked.concat(inEffect);
    }
    // 5.62: the jurisdiction the question named leads; the rest follow as other jurisdictions in the state.
    const nj = namedJurisdictions(ctx.intent, rows);
    if (nj.hit.length) {
      const rest = rows.filter((r) => !nj.hit.includes(r)).map((r, i) => ({ r, i, d: sourceDate(r) }))
        .sort((a, b) => (b.d || '').localeCompare(a.d || '') || a.i - b.i).slice(0, 5).map((x) => x.r);
      const total = preview ? null : count;
      const more = total == null ? 0 : Math.max(0, total - nj.hit.length - rest.length);
      listed = rest;
      head = `Named in the question: ${nj.hit.map(namedRowText).join('; ')} (DC Hub permitting intel).`
        + (total == null ? ` ${countWord(rawRows.length)}${where} shown in this preview (the full count is withheld).`
          : ` ${countWord(total)} on record${where} in all.`)
        + (rest.length ? ` Other ${st ? st + ' ' : ''}jurisdictions: ${rest.map(rowLead).join('; ')}${more ? ` (and ${fmt(more)} more)` : ''}.` : '');
    } else if (nj.asked.length) {
      const asOf = day(m.p.as_of) || newest || todayDay;
      head = `No published moratorium record for ${nj.asked.join(' or ')} on file as of ${asOf} (DC Hub permitting intel).`
        + (rows.length || count ? ` Other ${st ? st + ' ' : ''}jurisdictions: ` + head : '');
    }
    facts.push({ tool: 'get_permitting_intel', step: m.e.step, entity: st || 'US', as_of: newest, text: head });
    if (undated) {
      ne.push(`${undated} of the ${rows.length} moratorium records shown carry no source date (as_of), so they are not ranked as most recent; the date DC Hub loaded a record is not its date.`);
    }
    if (preview) ne.push('This read is a preview: the moratorium rows shown are the newest few, and the full count is withheld at this access level.');
    // Item 1: the records follow news reports, not every municipal register; an absent jurisdiction is unchecked.
    if (rows.length) ne.push(`DC Hub's moratorium records come from published reports, not a pass over every ${st ? `${st} ` : ''}county and city register: a jurisdiction not listed here is unchecked, which is not a finding of none.`);
    const z = by.zoning;
    const zRows = z && Array.isArray(z.p.records) ? z.p.records.filter(isObj) : [];
    const zc = z ? (isPreview(z.p) ? null : (num(z.p.count) ?? zRows.length)) : null;
    let zLine = '';
    if (z && (zc != null || zRows.length)) {
      zLine = zc ? `${fmt(zc)} zoning-restriction record${zc === 1 ? '' : 's'} on record${where} (DC Hub permitting intel).`
        : zRows.length ? `${fmt(zRows.length)} zoning-restriction record${zRows.length === 1 ? '' : 's'} shown${where} in this preview (DC Hub permitting intel).`
          : `No zoning-restriction record is published${where || ' for the US'} in DC Hub's permitting intel.`;
      facts.push({ tool: 'get_permitting_intel', step: z.e.step, entity: st || 'US', as_of: null, text: zLine });
    }
    const l = by.legislation;
    let billLine = '';
    let billsLoaded = null;
    if (l) {
      if (l.p.loaded === false) { billLine = BILLS_NOT_LOADED; ne.push(BILLS_NOT_LOADED); billsLoaded = false; }
      else {
        const bc = num(l.p.count) ?? (Array.isArray(l.p.bills) ? l.p.bills.length : null);
        const ld = day(l.p.as_of);
        if (bc != null) {
          billsLoaded = true;
          billLine = `${fmt(bc)} data-center bill${bc === 1 ? '' : 's'} tracked${where} (Open States${ld ? `, as of ${ld}` : ''}).`;
          facts.push({ tool: 'get_permitting_intel', step: l.e.step, entity: st || 'US', as_of: ld, text: billLine });
        }
      }
    }
    // dec-morat (2026-12-01): a zoning / rezoning vote ask. DC Hub keeps no vote records as their own kind, so absence
    // is missing coverage, never "none". Zoning records for the named place lead when there are any; the dated local
    // reports (class=local_sentiment) follow, each with its date, stance and source, labelled as reports, not votes.
    const votes = zoningVoteAsk(ctx.intent);
    const lsx = by.local_sentiment;
    const lsRowsAll = lsx && Array.isArray(lsx.p.records) ? lsx.p.records.filter(isObj) : [];
    const placeNames = nj.asked.concat(nj.hit.map((r) => one(r.jurisdiction)));
    const placeLabel = placeNames.length ? `${placeNames[0]}${st && !placeNames[0].endsWith(`, ${st}`) ? `, ${st}` : ''}` : (st || 'the US');
    const lsRows = namedRows(lsRowsAll, nj.asked, nj.hit.map((r) => one(r.jurisdiction)))
      .map((r, i) => ({ r, i, d: sourceDate(r) })).sort((a, b) => (b.d || '').localeCompare(a.d || '') || a.i - b.i).map((x) => x.r);
    const zNamed = namedRows(zRows, nj.asked, nj.hit.map((r) => one(r.jurisdiction)));
    let voteLine = '';
    if (votes) {
      const lsText = (r) => `${sourceDate(r) || 'undated'}: ${one(r.title) || one(r.detail) || 'untitled report'}`
        + `${one(r.stance) ? ` (${one(r.stance)})` : ''}${srcUrl(r) ? ` ${srcUrl(r)}` : ''}`;
      voteLine = zNamed.length
        ? `Zoning records on file for ${placeLabel}, newest first: ${zNamed.slice(0, 3).map(lsText).join('; ')} (DC Hub permitting intel).`
        : `DC Hub does not track zoning or rezoning votes as their own dated records, so it cannot list votes for ${placeLabel}: that is missing coverage, not a finding that no vote took place.`;
      if (!zNamed.length) ne.push(`Zoning and rezoning votes are not tracked as their own records in DC Hub; no vote list for ${placeLabel} is available, which is not a finding of none.`);
      if (lsx) {
        const lsPrev = isPreview(lsx.p);
        voteLine += lsRows.length
          ? ` Dated local reports for ${placeLabel} (news reports, not vote records), newest first: ${lsRows.slice(0, 3).map(lsText).join('; ')}.`
          : ` No dated local report for ${placeLabel} ${lsPrev ? 'is among the rows shown in this preview' : 'is on file in DC Hub'}.`;
        if (lsRows.length) {
          facts.push({ tool: 'get_permitting_intel', step: lsx.e.step, entity: st || 'US', as_of: sourceDate(lsRows[0]),
            text: `Dated local reports for ${placeLabel}: ${lsRows.slice(0, 5).map(lsText).join('; ')}.` });
        }
      }
    }
    // GDL 2026-11-25 item 1c: each record listed in the lead carries its own source link in the evidence, so a
    // reader can open the record behind "Most recent" (the named-jurisdiction line already prints its link inline).
    const linked = listed.filter((r) => srcUrl(r));
    if (linked.length) {
      facts.push({ tool: 'get_permitting_intel', step: m.e.step, entity: st || 'US', as_of: newest,
        text: `Record sources: ${linked.map((r) => `${rowText(r)} ${srcUrl(r)}`).join('; ')}.` });
    }
    // dec-morat (2026-12-01): coverage per layer. "none on record" (the layer is read and holds nothing here) is kept
    // apart from "not covered" (the layer is not loaded, or the kind of record is not kept), and the oldest newest-row
    // date among the layers read is named with its age.
    const rb = isObj(m.p.review_backlog) ? m.p.review_backlog : null;
    const coverage = [];
    coverage.push({ layer: 'moratorium', scope: st || 'US', status: (preview ? rows.length : count) ? 'on_record' : 'none_on_record',
      on_record: count, rows_shown: rawRows.length, jurisdictions_shown: rows.length, newest_as_of: newest, age_days: newest ? daysBetween(newest, todayDay) : null,
      unreviewed_candidates: rb ? num(rb.unreviewed_candidates) : null, newest_candidate_as_of: rb ? day(rb.newest_candidate_as_of) : null,
      basis: 'curated records from a news scan; a jurisdiction with no record is none on record, not a finding that no measure exists' });
    if (z) {
      const zDates = zRows.map(sourceDate).filter(Boolean).sort();
      const zn = zDates.length ? zDates[zDates.length - 1] : null;
      coverage.push({ layer: 'zoning', scope: st || 'US', status: (zc || zRows.length) ? 'on_record' : zc === 0 ? 'none_on_record' : 'unknown',
        on_record: zc, rows_shown: zRows.length, newest_as_of: zn, age_days: zn ? daysBetween(zn, todayDay) : null });
    }
    if (l) coverage.push({ layer: 'legislation', scope: st || 'US', status: billsLoaded === false ? 'not_covered' : billsLoaded ? 'on_record' : 'unknown',
      on_record: null, newest_as_of: day(l.p.as_of), age_days: day(l.p.as_of) ? daysBetween(day(l.p.as_of), todayDay) : null });
    if (votes) {
      coverage.push({ layer: 'zoning_votes', scope: placeLabel, status: zNamed.length ? 'on_record' : 'not_covered', on_record: null,
        newest_as_of: null, age_days: null, basis: 'DC Hub keeps no vote-event records; zoning records and dated local reports are the nearest it holds' });
      if (lsx) {
        const ld = lsRows.map(sourceDate).filter(Boolean).sort();
        const lsn = ld.length ? ld[ld.length - 1] : null;
        coverage.push({ layer: 'local_reports', scope: placeLabel, status: lsRows.length ? 'on_record' : isPreview(lsx.p) ? 'unknown' : 'none_on_record',
          on_record: lsRows.length, newest_as_of: lsn, age_days: lsn ? daysBetween(lsn, todayDay) : null });
      }
    }
    const dated = coverage.filter((c) => c.newest_as_of && c.status === 'on_record');
    const thinnest = dated.length ? dated.slice().sort((a, b) => a.newest_as_of.localeCompare(b.newest_as_of))[0] : null;
    const LAYER = { moratorium: 'moratorium records', zoning: 'zoning records', legislation: 'bill status', local_reports: 'local reports', zoning_votes: 'zoning votes' };
    const covParts = coverage.map((c) => {
      const nm = `${LAYER[c.layer] || c.layer}`;
      if (c.status === 'not_covered') return `${nm}: not covered${c.layer === 'legislation' ? ' (feed not loaded)' : c.layer === 'zoning_votes' ? ' (not kept as records)' : ''}`;
      if (c.status === 'none_on_record') return `${nm}: none on record${c.scope && c.scope !== 'US' ? ` for ${c.scope}` : ''}`;
      if (c.status === 'on_record') {
        return `${nm}: newest ${c.newest_as_of || 'undated'}${c.age_days != null ? ` (${c.age_days} day${c.age_days === 1 ? '' : 's'} old${thinnest === c && dated.length > 1 ? ', the oldest layer read' : ''})` : ''}`;
      }
      return null;
    }).filter(Boolean);
    const coverageLine = covParts.length ? `Coverage: ${covParts.join('; ')}.` : '';
    if (coverageLine) facts.push({ tool: 'get_permitting_intel', step: m.e.step, entity: st || 'US', as_of: thinnest ? thinnest.newest_as_of : null, text: coverageLine });
    const records = [];
    const seen = new Set();
    for (const r of rows.concat(zRows, votes ? lsRows : [])) {
      const rec = permittingRecord(r);
      const k = rec && `${rec.kind}|${rec.id ?? rec.source_url}|${rec.jurisdiction.name}`;
      if (rec && !seen.has(k)) { seen.add(k); records.push(rec); }
    }
    records.sort((a, b) => (b.as_of || '').localeCompare(a.as_of || ''));
    const headline = (votes ? [voteLine, head, billLine, coverageLine]
      : [head, zLine, billLine, coverageLine]).filter(Boolean).join(' ');
    return { kind: 'permitting', requested_mw: null, geography: st || 'US', headline, verdict: null,
      evidence: facts.map((f) => f.text), not_established: ne, as_of: newest, relay: null,
      records: records.slice(0, 40), coverage, preview: preview || undefined,
      source: 'Source: DC Hub (dchub.cloud) permitting intel, each record dated in its own line.',
      facts: facts.map(publicFact) };
  } catch (_e) { return null; }
}
