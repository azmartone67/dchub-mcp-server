// queue-file-dates.mjs — the newest and oldest publisher file dates behind one ISO's interconnection-queue rows.
//
// Grok fix-all 2026-11-27 item 9 (owner: "Print both file dates") put this clause on the headline's queue line
// (lib/cross-domain-answer.mjs). 2026-12-01 (QA Reno P2, Grok GDL item 8): the get_refined_queue FACT text, which
// execute_plan prints in evidence and facts[] (the NV / AZ "requests from the CAISO queue file located in ..." line),
// still said "(as of 2026-07-16; ...)" alone. 07-16 is CAISO's own Cluster 15 file, which CAISO has not reposted; the
// Public Queue Report rows beside it are dated 2026-11-30. The backend says so in source_staleness.stale_isos.<ISO>; this
// module reads it once for both lines. as_of stays the oldest date (no answer is fresher than its stalest input); only
// the words change. Kept in its own module because cross-domain-answer.mjs imports plan-step-facts.mjs.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

// "<ISO> source files: newest dated <day>, oldest <file> dated <day>" when a get_refined_queue payload says the ISO's
// queue was summed from files of different publisher dates; otherwise null. `iso` picks the ISO; with none (or one the
// block does not carry) a block naming exactly one ISO is used.
export function queueFileDatesText(p, iso) {
  try {
    const stale = isObj(p) && isObj(p.source_staleness) && isObj(p.source_staleness.stale_isos) ? p.source_staleness.stale_isos : null;
    if (!stale) return null;
    const key = iso && isObj(stale[iso]) ? iso : (Object.keys(stale).length === 1 ? Object.keys(stale)[0] : null);
    const e = key ? stale[key] : null;
    if (!isObj(e)) return null;
    const newest = day(e.newest_file_date);
    const oldF = isObj(e.oldest_file) ? e.oldest_file : {};
    const oldest = day(oldF.file_date) || day(e.source_as_of);
    if (!newest || !oldest || newest === oldest) return null;
    let name = '';
    try { name = typeof oldF.url === 'string' ? decodeURIComponent(new URL(oldF.url).pathname.split('/').pop() || '') : ''; } catch (_e) { name = ''; }
    return `${key} source files: newest dated ${newest}, oldest${name ? ` ${name}` : ''} dated ${oldest}`;
  } catch (_e) { return null; }
}

// " (<queueFileDatesText>)" or null: the headline clause.
export function queueFileDatesClause(p, iso) {
  const t = queueFileDatesText(p, iso);
  return t ? ` (${t})` : null;
}
