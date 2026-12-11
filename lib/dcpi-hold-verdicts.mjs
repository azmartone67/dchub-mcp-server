// DCPI hold #117162 on keyless MCP answers (owner 2026-11-30: "Yes, hide them").
//
// Until now the MCP server kept serving held-market scores and verdicts (owner 2026-11-24, be#9358), and only
// rewrote /dcpi links (lib/dcpi-hold-links.mjs). The owner has now decided that a KEYLESS caller gets no DCPI score
// or verdict for a held market, which matches the hold on the website (config/dcpi-hold.json
// hold_hides_verdicts: true). Keyed callers are unchanged.
//
// What it does, on a keyless result only:
//   1. Structured: any object whose own market (market_slug / slug / subject / market / market_name) is held loses
//      its score and verdict keys; a `dcpi_verdict` / `verdict` object about a held market is dropped whole.
//   2. Text: every sentence (or `;` clause) that names a held market, a held ISO or a held state AND carries a
//      verdict word (BUILD / CAUTION / AVOID) or a composite score is dropped. A string left empty is removed from
//      its array (a fact row, a content block); a JSON text block is parsed, scrubbed and written back.
//   3. structuredContent.dcpi_hold names the held markets once, so the agent says the verdict is held instead of
//      guessing one.
// The held list is the same config/dcpi-hold.json lib/dcpi-hold-links.mjs reads. hold_hides_verdicts: false makes
// this step a no-op. Flag DCHUB_DCPI_HOLD_KEYLESS=1 (default OFF: with it unset every answer is origin/main byte for
// byte, so the byte-identity and old-policy suites keep holding). PURE apart from reading the JSON once; never throws.
import { readFileSync } from 'node:fs';
import { HOLD_PATH, loadHold, isHeldMarket, compileHold } from './dcpi-hold-links.mjs';
import { DCPI_MARKETS } from './dcpi-markets.data.mjs';
import { TOP_METRO_PARTIAL_BASIS } from './top-metros.mjs';

export function hidesVerdicts(path = HOLD_PATH) {
  try { return JSON.parse(readFileSync(path, 'utf8')).hold_hides_verdicts !== false; } catch (_) { return true; }
}

const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildHold(cfg = loadHold(), hides = hidesVerdicts()) {
  const H = compileHold(cfg);
  const names = new Set();
  const others = new Set();
  for (const [slug, name, , iso, rto, aliases] of DCPI_MARKETS) {
    if (!isHeldMarket(slug, {}, H)) {
      others.add(String(name));
      for (const g of [iso, rto]) if (g && !cfg.held_isos.includes(String(g).toUpperCase())) others.add(String(g));
      continue;
    }
    names.add(String(name).toLowerCase());
    for (const a of aliases || []) if (String(a).length >= 3) names.add(String(a).toLowerCase());
    names.add(slug.replace(/-/g, ' '));
  }
  for (const i of cfg.held_isos) names.add(i.toLowerCase());
  for (const st of cfg.held_states) if (st === 'AZ') names.add('arizona');
  const list = [...names].sort((a, b) => b.length - a.length).map(esc);
  const nameRe = list.length ? new RegExp(`(?<![a-z0-9])(?:${list.join('|')})(?![a-z0-9])`, 'i') : null;
  // Places that are NOT held, case-sensitive as written ("Reading", "PJM"), to tell a string about one held market
  // ("SUMMARY: DCPI 43.9/100" under "ENTITY: Dallas") from one that also covers a market whose verdict is public.
  const ol = [...others].filter((w) => w.length >= 3).sort((a, b) => b.length - a.length).map(esc);
  const otherRe = ol.length ? new RegExp(`(?<![A-Za-z0-9])(?:${ol.join('|')})(?![A-Za-z0-9])`) : null;
  // name/alias -> slug, so a hold found only in text still names its market in dcpi_hold.markets (compact = full).
  const slugOf = new Map();
  for (const [slug, name, , , , aliases] of DCPI_MARKETS) {
    if (!isHeldMarket(slug, {}, H)) continue;
    for (const n of [name, slug.replace(/-/g, ' '), ...(aliases || [])]) if (String(n).length >= 3) slugOf.set(String(n).toLowerCase(), slug);
  }
  return { H, nameRe, otherRe, hides, slugOf };
}

function noteHeld(seg, B, found) {
  if (!found || !B.nameRe || !B.slugOf) return;
  const re = new RegExp(B.nameRe.source, 'gi');
  let m;
  while ((m = re.exec(seg))) { const sl = B.slugOf.get(m[0].toLowerCase()); if (sl) found.add(sl); }
}

let _B = buildHold();
export function _setForTest(cfg, hides = true) { _B = cfg ? buildHold(cfg, hides) : buildHold(); }

export function keylessHoldOn(env = process.env) {
  return String((env && env.DCHUB_DCPI_HOLD_KEYLESS) ?? '').trim() === '1';
}

const VERDICT_RE = /\b(?:BUILD|CAUTION|AVOID)\b/;
// Grok 2026-12-10: "BUILD/CAUTION/AVOID" written as the slash-joined list of options names no verdict ("no
// BUILD/CAUTION/AVOID verdict was produced"). Counted as one, it dropped the keyless Dallas and Texas siting headline
// whole, so block 0 opened with the Source line alone. Any single verdict word elsewhere still counts.
const VERDICT_LIST_RE = /\bBUILD\s*\/\s*CAUTION\s*\/\s*AVOID\b/gi;
const VERDICT_WORD = { test: (s) => VERDICT_RE.test(String(s).replace(VERDICT_LIST_RE, ' ')) };
const SCORE = /\bcomposite(?:\s+score)?\s*(?:of\s*)?\d|\bDCPI\b[^.;]{0,40}\b\d{1,3}\.\d\b|\b\d{1,3}\.\d\s*\/\s*100\b|\btime to power (?:under 24|24 to 48|over 48) months\b/i;   // 5.83: the open band is read from the held score row
const VERDICT_KEYS = new Set(['verdict', 'dcpi_verdict', 'verdict_reason', 'composite_score', 'composite',
  'dcpi_score', 'dcpi_composite', 'dcpi_rank', 'dcpi_percentile', 'score', 'rank', 'percentile', 'grade',
  // GDL 2026-11-30 item 3: get_market_dcpi_rank's verdict_meaning opens "CAUTION is about the next megawatt".
  'verdict_meaning',
  // 5.83: the open time-to-power band is read from the held score row.
  'time_to_power_band',
  // Grok #762 HOLD CHECK, keyless probe 2026-12-10 05:20Z: get_market_dcpi_rank (Midland–Odessa, The Woodlands,
  // McAllen, Baton Rouge, Little Rock, Chaska) and execute_plan market rows dropped `verdict` but kept
  // composite_score_band "CAUTION" (the verdict under another name) and verdict_reasons ("meets the 50.0 floor the
  // CAUTION band requires"). The sub-score bands go too: each is a BUILD/CAUTION/AVOID word for the held market.
  'composite_score_band', 'verdict_reasons', 'avoid_verdict_reason', 'verdict_band', 'dcpi_band',
  'excess_power_score_band', 'excess_power_band', 'constraint_score_band', 'constraint_band']);
const ID_KEYS = ['market_slug', 'slug', 'subject', 'market', 'market_name'];

function heldSubject(obj, B) {
  for (const k of ID_KEYS) {
    let v = obj[k];
    // get_market_intel: market is {id: 'phoenix', name: 'Phoenix'} (GDL 2026-11-30 item 3, e4 kept siting.dcpi.verdict).
    if (v && typeof v === 'object' && !Array.isArray(v)) v = [v.id, v.slug, v.name].find((x) => typeof x === 'string' && x.trim());
    if (typeof v !== 'string' || !v.trim()) continue;
    const slug = v.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    // 2026-12-08 (live DA11 vs DFW18 compare): a facility row named "Equinix DA11 Dallas" matched the held name "Dallas"
    // and its own slug landed in dcpi_hold.markets as if it were a market. The subject is the market the name matched.
    const nm = B.nameRe ? v.match(new RegExp(B.nameRe.source, 'i')) : null;
    const named = nm ? ((B.slugOf && B.slugOf.get(nm[0].toLowerCase()))
      || nm[0].toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')) : null;
    if (isHeldMarket(slug, { state: typeof obj.state === 'string' ? obj.state : null,
      iso: typeof obj.iso === 'string' ? obj.iso : null }, B.H)) {
      // Grok #727 (2026-12-09): facility_rows rows now carry a slug ("aligned-aligned-phoenix-campus-ac6ab1fc"), and a
      // slug the market catalog does not know was held because it contains "phoenix", so the facility slug itself landed
      // in dcpi_hold.markets. dcpi_hold.markets holds markets only: an unknown slug that names a held market is that market.
      if (B.H && B.H.bySlug && !B.H.bySlug.has(slug) && named) return named;
      return slug;
    }
    if (named) return named;
  }
  return null;
}

// One sentence / clause is a leak when it carries a verdict word or a score and either names a held place itself or
// sits in a string that is only about held places (ctxHeld).
function leaks(seg, B, ctxHeld = false) {
  return !!(B.nameRe && (ctxHeld || B.nameRe.test(seg)) && (VERDICT_WORD.test(seg) || SCORE.test(seg)));
}
function onlyHeld(text, B) {
  if (!B.nameRe || !B.nameRe.test(text)) return false;
  const rest = text.replace(new RegExp(B.nameRe.source, 'gi'), ' ');
  return !(B.otherRe && B.otherRe.test(rest));
}

// GDL 2026-11-30 item 1: a sentence that names a held market with its verdict keeps the market and its supporting
// reads; only the verdict and score go ("Midland–Odessa, Texas (ERCOT): DCPI held (hold #117162)"). The hold note asks
// for exactly that: "answer with the supporting reads". A sentence still leaking after this is dropped as before.
const V = '(?:BUILD|CAUTION|AVOID)';
// GDL 2026-12-01 item 7: the user-facing words for a held verdict carry no hold id ("hold #117162" leaked into leads
// and not_established lines a relay quotes). Since 2026-12-03 (Grok recheck of #546) dcpi_hold carries no id either; the "do not state,
// estimate or infer" instruction goes to answer_guide (withKeylessHeldVerdicts), never into answer text.
export const HELD_ONE = 'DCPI verdict not available for this market right now';
export const HELD_MANY = 'DCPI verdicts not available for these markets right now';
const HELD_TEXT_RE = /\bnot available (?:for th(?:is|ese) markets? )?right now\b/g;
const NUMP = '\\s*\\(\\s*\\d{1,3}(?:\\.\\d+)?(?:\\s*\\/\\s*100)?\\s*\\)';
const REDACT = [
  [new RegExp(`\\bTop DCPI ${V} markets\\b`, 'g'), 'Top DCPI-ranked markets'],
  [new RegExp(`\\ball DCPI ${V}\\b`, 'g'), HELD_MANY],
  [new RegExp(`\\bDCPI ${V}(?:, ${V})+(?: in that order)?`, 'g'), HELD_MANY],
  [new RegExp(`\\b(DCPI|Data Center Power Index \\(DCPI\\))(\\s+verdict)?(\\s+for [^:.;]{1,60})?:?\\s+${V}\\b(?:${NUMP})?(?:,\\s*composite\\s+\\d{1,3}(?:\\.\\d+)?(?:\\s*\\/\\s*100)?)?`, 'g'),
    (m, pre, vv, f) => (f ? `${pre} verdict${f}: not available right now` : `${pre} verdict not available for this market right now`), true],
  [/,?\s*composite(?:\s+score)?\s*(?:of\s*)?\d{1,3}(?:\.\d+)?(?:\s*\/\s*100)?/gi, ''],
];
// A redacted sentence is kept only when it still says something besides the hold: a figure or a supporting read
// outside its parentheses ("time to power withheld", "for 50 MW"). "Dallas: DCPI held." alone is dropped, as before.
export function substantive(r) {
  const t = String(r).replace(HELD_TEXT_RE, '').replace(/\([^()]*\)/g, '').replace(/\d{4}-\d{2}-\d{2}/g, '');
  return /\d/.test(t) || /\b(?:queue|headroom|time to power|withheld|requested|firm supply|demand|facilities)\b/i.test(t);
}

// A verdict is redacted only when the clause it sits in (back to the last ; | or sentence start) names a held place;
// "Ashburn DCPI verdict: AVOID; Dallas DCPI verdict: CAUTION" keeps Ashburn's (not held) and holds Dallas's.
export function redactSeg(seg, B = _B) {
  let out = seg;
  for (const [re, to, scoped] of REDACT) {
    out = out.replace(re, (...a) => {
      const m = a[0];
      const off = a[a.length - 2];
      const str = a[a.length - 1];
      if (scoped && B && B.nameRe) {
        const before = str.slice(0, off);
        const cut = Math.max(before.lastIndexOf(';'), before.lastIndexOf(' | '), before.lastIndexOf('. '));
        if (!B.nameRe.test(before.slice(cut + 1) + m)) return m;
      }
      return typeof to === 'function' ? to(...a) : m.replace(re.global ? new RegExp(re.source, re.flags.replace('g', '')) : re, to);
    });
  }
  return out;
}

export function scrubText(text, B = _B, found = null) {
  if (typeof text !== 'string' || !B.nameRe || !B.nameRe.test(text)) return text;
  if (!VERDICT_WORD.test(text) && !SCORE.test(text)) return text;
  const t = text.trim();
  if (t[0] === '{' || t[0] === '[') {
    try { return JSON.stringify(scrubNode(JSON.parse(t), B, 0, found || new Set())); } catch (_) { /* prose */ }
  }
  const ctx = onlyHeld(text, B);
  let hold = null;   // the column indexes of the last markdown table header that has DCPI verdict / score columns
  const lines = text.split('\n').map((line) => {
    // Markdown table row: a held market's verdict and score cells read "held"; the row and its other cells stay.
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.split('|');
      const isRow = cells.some((c) => /^(?:BUILD|CAUTION|AVOID)$/.test(c.trim()));
      if (!isRow) {
        const idx = cells.map((c, i) => (/verdict|composite|dcpi score|^score$|^dcpi$/i.test(c.trim()) ? i : -1)).filter((i) => i >= 0);
        if (idx.length) { hold = idx; return line; }
      }
      if (hold && !/^[\s|:-]+$/.test(line) && B.nameRe.test(line)) {
        for (const i of hold) if (cells[i] != null && cells[i].trim()) cells[i] = ' held ';
        return cells.join('|');
      }
      if (!hold && isRow && B.nameRe.test(line)) {   // no header seen: the verdict cell and a score right after it
        for (let i = 0; i < cells.length; i++) {
          if (!/^(?:BUILD|CAUTION|AVOID)$/.test(cells[i].trim())) continue;
          cells[i] = ' held ';
          if (cells[i + 1] != null && /^\s*\d{1,3}(?:\.\d+)?\s*$/.test(cells[i + 1])) cells[i + 1] = ' held ';
        }
        return cells.join('|');
      }
      return line;
    }
    const sents = line.split(/(?<=[.!?])\s+(?=[A-Z"(→*])/);
    const kept = [];
    let dropNextGuide = false;
    for (const s0 of sents) {
      if (dropNextGuide && /^State (?:that|this)\b/.test(s0)) { dropNextGuide = false; continue; }
      dropNextGuide = false;
      if (!leaks(s0, B, ctx)) { kept.push(s0); continue; }
      noteHeld(s0, B, found);
      const r = redactSeg(s0, B);
      // ...or it names the held market for the sentences after it on this line, which do not name it themselves
      // (an evidence line "<market> (<ISO>): DCPI BUILD. Queue: … Headroom: …" keeps "<market> (<ISO>): DCPI held").
      const rest = sents.slice(sents.indexOf(s0) + 1).join(' ');
      const labels = sents.indexOf(s0) === 0 && rest && !(B.nameRe && B.nameRe.test(rest));
      if (r !== s0 && !leaks(r, B, ctx) && (substantive(r) || labels)) { kept.push(r); continue; }
      const s = s0;
      const sep = / \| /.test(s) ? ' | ' : '; ';
      const clauses = s.split(sep === ' | ' ? / \| / : /;\s+/);
      const mapped = clauses.map((cl) => (leaks(cl, B, ctx) && substantive(redactSeg(cl, B)) ? redactSeg(cl, B) : cl));
      const ok = mapped.filter((cl) => !leaks(cl, B, ctx));
      // MCP health benchmark 2026-12-08 item 3a: "Siting read for 100 MW, Mesa: site verdict BUILD at … (DC Hub site
      // analysis, site-level; power infrastructure BUILD)." dropped its opening clause and led the answer with the
      // fragment "power infrastructure BUILD)." A '; ' that sits inside parentheses does not end a clause, so a dropped
      // clause there leaves a fragment: the whole sentence goes, as it did before the clause split. "Dallas: CAUTION
      // (43.9); Atlanta: BUILD (60.1)" splits outside parentheses and keeps Atlanta's.
      const paren = (cl) => (cl.match(/\(/g) || []).length - (cl.match(/\)/g) || []).length;
      const headDropped = sep === '; ' && clauses.some((cl) => paren(cl) !== 0) && mapped.some((cl) => leaks(cl, B, ctx));
      // Every clause may survive once a held clause is redacted (not only when one is dropped).
      if (!headDropped && ok.length && ok.join(sep) !== s) {
        // "SUMMARY: DCPI 43.9/100 | Tracked 7,302 MW": the label stays on the first clause that is kept.
        const lab = /^([A-Z][A-Z_ ]{1,30}:\s)/.exec(clauses[0]);
        if (lab && leaks(clauses[0], B, ctx) && !ok[0].startsWith(lab[1])) ok[0] = lab[1] + ok[0];
        kept.push(ok.join(sep)); continue;
      }
      dropNextGuide = /(?:LEAD WITH|STATE) THE VERDICT/i.test(s);
    }
    return kept.join(' ');
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const hasOwnId = (o) => ID_KEYS.some((k) => o[k] != null && o[k] !== '');

function scrubNode(node, B, depth, found, inherited = null) {
  if (depth > 40 || node == null) return node;
  if (typeof node === 'string') { const t = scrubText(node, B, found); return t; }
  if (Array.isArray(node)) {
    const out = [];
    const seen = new Set();
    for (const v of node) {
      const r = scrubNode(v, B, depth + 1, found, inherited);
      if (r === '' && v !== '') continue;                                  // a sentence that was all leak
      // Two finalists on one grid read the same once their names went (GDL 2026-11-30 item 1, MISO line twice).
      if (typeof r === 'string' && r !== v && seen.has(r)) continue;
      if (typeof r === 'string') seen.add(r);
      if (r && typeof r === 'object' && !Array.isArray(r) && v && typeof v === 'object'
        && typeof v.text === 'string' && v.text !== '' && r.text === '' && Object.keys(r).every((k) => k === 'text'
          || k === 'type' || k === 'tool' || k === 'as_of' || k === 'entity')) continue;   // a fact / content row
      out.push(r);
    }
    return out;
  }
  if (typeof node !== 'object') return node;
  // A nested block with no market of its own (siting.dcpi under a held market) is about its parent's market.
  const held = heldSubject(node, B) || (hasOwnId(node) ? null : inherited);
  if (held) found.add(held);
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (held && VERDICT_KEYS.has(k)) continue;
    if (held && k === 'time_to_power' && v && typeof v === 'object' && v.band) continue;   // 5.83: siting.time_to_power
    if ((k === 'dcpi_verdict' || k === 'verdict') && v && typeof v === 'object' && !Array.isArray(v)) {
      const sub = heldSubject(v, B) || (typeof v.text === 'string' && leaks(v.text, B) ? 'text' : null);
      if (sub) { if (sub !== 'text') found.add(sub); continue; }
    }
    // Rows of a list carry their own market; only plain nested objects inherit.
    out[k] = scrubNode(v, B, depth + 1, found, Array.isArray(v) ? null : held);
  }
  return out;
}

export const HOLD_NOTE = 'DC Hub holds the Data Center Power Index (DCPI) score and verdict for this market '
  + 'for now. Do not state, estimate or infer one; answer with the supporting reads.';

// Grok -> Brain 2026-12-06 item 3 (completeness_contradiction, get_market_dcpi_rank): a keyless top-20 answer for a
// held market (Dallas) kept the stamp "The verdict and composite score are in this answer" while this step had just
// removed both and dcpi_hold said they are held. On a held answer the stamp says what the body carries.
export const HELD_TOP_METRO_BASIS = 'This is one of the 20 largest US data-center markets by tracked capacity. DC Hub '
  + 'holds its DCPI verdict and composite score for now (see dcpi_hold), and the DCPI sub-scores (excess-power, '
  + 'grid-constraint, time-to-power) are withheld from this answer.';

function heldBasis(out) {
  const s = JSON.stringify(out);
  return s.includes(TOP_METRO_PARTIAL_BASIS) ? JSON.parse(s.split(TOP_METRO_PARTIAL_BASIS).join(HELD_TOP_METRO_BASIS)) : out;
}

export const GUIDE_HELD = 'A DCPI verdict marked not available is held by DC Hub (see dcpi_hold): do not state, estimate or infer one; answer with the supporting reads.';

// The step. keyless: true when the caller sent no API key. Returns the same object when nothing changes.
export function withKeylessHeldVerdicts(result, { keyless, env = process.env, B = _B } = {}) {
  try {
    if (!keyless || !keylessHoldOn(env) || !B.hides || result == null || typeof result !== 'object') return result;
    const before = JSON.stringify(result);
    if (!B.nameRe || !B.nameRe.test(before)) return result;
    const found = new Set();
    let out = scrubNode(result, B, 0, found);
    const changed = JSON.stringify(out) !== before;
    // An answer builder may already say a held verdict is not available (intent-answers / colocation-answer) with
    // nothing left to scrub: its answer_guide still gets the instruction (it left the not_established line).
    const saysHeld = before.includes(HELD_ONE) || before.includes(HELD_MANY) || before.includes('verdict for ') && /not available right now/.test(before);
    if (!changed && !saysHeld) return result;
    out = heldBasis(out);
    if (out.structuredContent && typeof out.structuredContent === 'object') {
      const markets = [...found].filter((s) => s !== 'text');
      if (changed || !out.structuredContent.dcpi_hold) out.structuredContent.dcpi_hold = { markets, note: HOLD_NOTE };
      // GDL 2026-12-01 item 7: the instruction to the agent lives in answer_guide, not in a not_established line.
      const g = out.structuredContent.answer_guide;
      if (typeof g === 'string' && !g.includes(GUIDE_HELD)) out.structuredContent.answer_guide = `${g.replace(/\s+$/, '')} ${GUIDE_HELD}`;
    }
    return out;
  } catch (_) { return result; }
}

// Grok -> Brain 2026-12-03: a keyless "rank markets for a 200 MW AI campus" returned three held markets (Midland, Upper
// Peninsula MI, Williston) with every verdict unavailable, and their position in a DCPI ranking still said they lead it.
// A keyless DCPI ranking (criteria=ai_ready) leaves held markets out, before the caller's limit, and says how many.
// Same flag and config as the scrub above. `limit` = the caller's; the body was read at the widest page.
export function keylessRankingHoldOn(a, keyless, env = process.env, B = _B) {
  return !!keyless && keylessHoldOn(env) && B.hides === true && String((a && a.criteria) || '').toLowerCase() === 'ai_ready';
}
export function dropHeldRankRows(body, limit, B = _B) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.results)) return body;
  const held = (r) => !!r && typeof r === 'object' && ['metro_slug', 'slug', 'market', 'market_slug'].some((k) => typeof r[k] === 'string'
    && isHeldMarket(r[k], { state: r.state || null, iso: r.iso || null }, B.H));
  const kept = body.results.filter((r) => !held(r));
  const dropped = body.results.length - kept.length;
  const n = Math.max(1, Math.min(50, Number(limit) || 10));
  // Nothing left (every row held): the rows stay as they were; the scrub takes their verdicts and says why.
  if (!kept.length) return { ...body, results: body.results.slice(0, n) };
  const results = kept.slice(0, n).map((r, i) => (typeof r.rank === 'number' ? { ...r, rank: i + 1 } : r));
  if (!dropped) return { ...body, results };
  return { ...body, results, ...(typeof body.result_count === 'number' ? { result_count: results.length } : {}),
    markets_left_out: { count: dropped, note: `${dropped} market${dropped === 1 ? '' : 's'} of the ${body.results.length} read ${dropped === 1 ? 'is' : 'are'} left out of this ranking because ${dropped === 1 ? 'its' : 'their'} DCPI score is not available right now; this is the order of the rest, not of every US market.` } };
}

// 5.88: the same rule for the site_selection_canvas shortlist. A keyless "where can I get 50 MW in the US" shortlisted
// Midland-Odessa, Phoenix and others whose verdict is not shown, so the answer named no place and its queue and headroom
// steps read those grids. A US-wide shortlist keeps the markets whose verdict can be shown; a caller who named a state or
// grid asked about that place and keeps every row. The body was read at the widest page; `limit` = the caller's.
const US_STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' '));
export function keylessCanvasHoldOn(a, keyless, env = process.env, B = _B) {
  const named = ['region', 'state', 'iso'].some((k) => { const v = String((a && a[k]) || '').trim(); return v && !/^(?:us|usa|united states|north[_ ]america)$/i.test(v); });
  return !!keyless && !named && keylessHoldOn(env) && B.hides === true;
}
export function dropHeldShortlist(body, limit, B = _B) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.shortlist)) return body;
  const n = Math.max(1, Math.min(50, Number(limit) || 12));
  // The canvas is a US shortlist, and its backend also lists Canadian markets (Montréal, QC): not an answer to "in the US".
  const us = body.shortlist.filter((r) => { const st = String((r && r.state) || '').toUpperCase(); return !/^[A-Z]{2}$/.test(st) || US_STATES.has(st); });
  const cut = dropHeldRankRows({ results: us.length ? us : body.shortlist }, n, B);
  const read = cut.results;
  const name = (r) => String((r && (r.market || r.slug)) || '');
  const was = name(body.shortlist[0]); const now = name(read[0]);
  const sy = body.synthesis && typeof body.synthesis === 'object' && body.synthesis.locked === true && typeof body.synthesis.message === 'string'
    ? { ...body.synthesis, message: body.synthesis.message.replace(/\(\d+ markets?\)/, `(${read.length} market${read.length === 1 ? '' : 's'})`)
      .split(was || '\u0000').join(now || was) } : body.synthesis;
  return { ...body, shortlist: read, ...(cut.markets_left_out ? { markets_left_out: cut.markets_left_out } : {}), ...(body.synthesis === undefined ? {} : { synthesis: sy }),
    ...(body.inputs && typeof body.inputs === 'object' && body.inputs.limit != null ? { inputs: { ...body.inputs, limit: n } } : {}) };
}
