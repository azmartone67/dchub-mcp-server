// queue-data-words.mjs: how a queue read's date is said (QA 2026-12-02).
//
// PJM and other ISOs serve a live file that carries no report date; DC Hub's source_as_of there is the day it fetched the
// file (source_as_of_basis 'live_feed_fetch_date'). The plan's answer_guide tells the agent to say "collected", and the
// fact header does, while the siting evidence said "queue data as of 2026-12-02". One rule for every composer.
// Pure; nothing here throws.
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
