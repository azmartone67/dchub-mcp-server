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
  return { H, nameRe, otherRe, hides };
}

let _B = buildHold();
export function _setForTest(cfg, hides = true) { _B = cfg ? buildHold(cfg, hides) : buildHold(); }

export function keylessHoldOn(env = process.env) {
  return String((env && env.DCHUB_DCPI_HOLD_KEYLESS) ?? '').trim() === '1';
}

const VERDICT_WORD = /\b(?:BUILD|CAUTION|AVOID)\b/;
const SCORE = /\bcomposite(?:\s+score)?\s*(?:of\s*)?\d|\bDCPI\b[^.;]{0,40}\b\d{1,3}\.\d\b|\b\d{1,3}\.\d\s*\/\s*100\b/i;
const VERDICT_KEYS = new Set(['verdict', 'dcpi_verdict', 'verdict_reason', 'composite_score', 'composite',
  'dcpi_score', 'dcpi_composite', 'dcpi_rank', 'dcpi_percentile', 'score', 'rank', 'percentile', 'grade']);
const ID_KEYS = ['market_slug', 'slug', 'subject', 'market', 'market_name'];

function heldSubject(obj, B) {
  for (const k of ID_KEYS) {
    const v = obj[k];
    if (typeof v !== 'string' || !v.trim()) continue;
    const slug = v.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (isHeldMarket(slug, { state: typeof obj.state === 'string' ? obj.state : null,
      iso: typeof obj.iso === 'string' ? obj.iso : null }, B.H)) return slug;
    if (B.nameRe && B.nameRe.test(v)) return slug;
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

export function scrubText(text, B = _B) {
  if (typeof text !== 'string' || !B.nameRe || !B.nameRe.test(text)) return text;
  if (!VERDICT_WORD.test(text) && !SCORE.test(text)) return text;
  const t = text.trim();
  if (t[0] === '{' || t[0] === '[') {
    try { return JSON.stringify(scrubNode(JSON.parse(t), B, 0, new Set())); } catch (_) { /* prose */ }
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
    for (const s of sents) {
      if (dropNextGuide && /^State (?:that|this)\b/.test(s)) { dropNextGuide = false; continue; }
      dropNextGuide = false;
      if (!leaks(s, B, ctx)) { kept.push(s); continue; }
      const sep = / \| /.test(s) ? ' | ' : '; ';
      const clauses = s.split(sep === ' | ' ? / \| / : /;\s+/);
      const ok = clauses.filter((cl) => !leaks(cl, B, ctx));
      if (ok.length && ok.length < clauses.length) {
        // "SUMMARY: DCPI 43.9/100 | Tracked 7,302 MW": the label stays on the first clause that is kept.
        const lab = /^([A-Z][A-Z_ ]{1,30}:\s)/.exec(clauses[0]);
        if (lab && leaks(clauses[0], B, ctx) && !ok[0].startsWith(lab[1])) ok[0] = lab[1] + ok[0];
        kept.push(ok.join(sep)); continue;
      }
      dropNextGuide = /LEAD WITH THE VERDICT/i.test(s);
    }
    return kept.join(' ');
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function scrubNode(node, B, depth, found) {
  if (depth > 40 || node == null) return node;
  if (typeof node === 'string') return scrubText(node, B);
  if (Array.isArray(node)) {
    const out = [];
    for (const v of node) {
      const r = scrubNode(v, B, depth + 1, found);
      if (r === '' && v !== '') continue;                                  // a sentence that was all leak
      if (r && typeof r === 'object' && !Array.isArray(r) && v && typeof v === 'object'
        && typeof v.text === 'string' && v.text !== '' && r.text === '' && Object.keys(r).every((k) => k === 'text'
          || k === 'type' || k === 'tool' || k === 'as_of' || k === 'entity')) continue;   // a fact / content row
      out.push(r);
    }
    return out;
  }
  if (typeof node !== 'object') return node;
  const held = heldSubject(node, B);
  if (held) found.add(held);
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (held && VERDICT_KEYS.has(k)) continue;
    if ((k === 'dcpi_verdict' || k === 'verdict') && v && typeof v === 'object' && !Array.isArray(v)) {
      const sub = heldSubject(v, B) || (typeof v.text === 'string' && leaks(v.text, B) ? 'text' : null);
      if (sub) { if (sub !== 'text') found.add(sub); continue; }
    }
    out[k] = scrubNode(v, B, depth + 1, found);
  }
  return out;
}

export const HOLD_NOTE = 'DC Hub holds the Data Center Power Index (DCPI) score and verdict for this market '
  + '(hold #117162). Do not state, estimate or infer one; answer with the supporting reads.';

// The step. keyless: true when the caller sent no API key. Returns the same object when nothing changes.
export function withKeylessHeldVerdicts(result, { keyless, env = process.env, B = _B } = {}) {
  try {
    if (!keyless || !keylessHoldOn(env) || !B.hides || result == null || typeof result !== 'object') return result;
    const before = JSON.stringify(result);
    if (!B.nameRe || !B.nameRe.test(before)) return result;
    const found = new Set();
    const out = scrubNode(result, B, 0, found);
    if (JSON.stringify(out) === before) return result;
    if (out.structuredContent && typeof out.structuredContent === 'object') {
      out.structuredContent.dcpi_hold = { hold_id: '117162', markets: [...found].filter((s) => s !== 'text'),
        note: HOLD_NOTE };
    }
    return out;
  } catch (_) { return result; }
}
