// queue-data-words.mjs: how a queue read's date is said (QA 2026-12-02).
//
// PJM and other ISOs serve a live file that carries no report date; DC Hub's source_as_of there is the day it fetched the
// file (source_as_of_basis 'live_feed_fetch_date'). The plan's answer_guide tells the agent to say "collected", and the
// fact header does, while the siting evidence said "queue data as of 2026-12-02". One rule for every composer.
// Pure; nothing here throws.
import { spokenDay } from './cite-day.mjs';
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** 'collected' when the queue date of this read is a fetch date, else 'as of'. */
export function queueDateWord(p) {
  if (!isObj(p)) return 'as of';
  const fr = isObj(p.freshness_by_iso) ? Object.values(p.freshness_by_iso).filter((f) => isObj(f) && f.source_as_of) : [];
  // The date said is the oldest ISO's; its own basis decides the word.
  const oldest = fr.slice().sort((a, b) => String(a.source_as_of).localeCompare(String(b.source_as_of)))[0];
  const basis = oldest ? oldest.source_as_of_basis : p.source_as_of_basis;
  return basis === 'live_feed_fetch_date' ? 'collected' : 'as of';
}

const dayOf = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
/** "queue data as of 2026-11-30", "queue data collected 2026-12-03", or, when the publisher's own file is older than DC
 *  Hub's read of it, both days: "queue data collected 2026-12-03, oldest report dated 2026-07-16" (Grok 2026-12-03: one old
 *  CAISO file made an answer about power now read as 140 days old, with no word that the queue is re-read daily). */
export function queueDatePhrase(p, asOf) {
  const word = queueDateWord(p);
  const rep = dayOf(asOf) || String(asOf || '');
  if (word === 'collected' || !isObj(p)) return `queue data ${word} ${rep}`;
  const f = isObj(p.freshness_by_iso) ? Object.values(p.freshness_by_iso).filter((x) => isObj(x) && dayOf(x.source_as_of) === rep)[0] : null;
  const got = spokenDay(f && f.last_refreshed) || spokenDay(p.last_refreshed);   // the America/Phoenix day (5.80): an evening read said tomorrow
  return got && rep && got > rep ? `queue data collected ${got}, oldest report dated ${rep}` : `queue data as of ${rep}`;
}
