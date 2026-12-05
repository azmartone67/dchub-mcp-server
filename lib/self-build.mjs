// self-build.mjs: which facility rows a colocation buyer cannot lease (Grok daily LAND 2026-12-02, item 4: "Colocation
// options in Ashburn for 500 kW" listed the AWS US-East-1 campus). Pure; never throws.
const isObjRow = (r) => !!r && typeof r === 'object' && !Array.isArray(r);
// LAND 2026-12-02 item 4: a cloud operator's own campus is not space a colocation buyer can lease. Matched on the
// OPERATOR field only ("AWS" in a multi-tenant building's on-ramp list is not its operator).
const SELF_BUILD_RE = /^(?:amazon(?:\s+(?:web services|data services|aws|\.com).*)?|aws(?:\s.*)?|microsoft(?:\s.*)?|azure|google(?:\s.*)?|alphabet|meta(?:\s+(?:platforms|data cent(?:er|re)s?).*)?|facebook(?:\s.*)?|apple(?:\s+inc\.?)?|oracle(?:\s+(?:cloud|corporation|corp).*)?|xai|openai|anthropic(?:\s+pbc)?)$/i;
// 5.89 (Grok 2026-12-05): a joint provider is read by its first party: "Anthropic / Fluidstack" is a lab's own campus that
// a partner builds, not colocation space ("Which colocation providers in Dallas can deliver 5 MW?" listed it).
const firstParty = (v) => String(v || '').split(/\s*(?:\/|&|\+|\band\b)\s*/i)[0];
export const selfBuildRow = (r) => isObjRow(r) && SELF_BUILD_RE.test(firstParty(r.provider || r.operator).replace(/[,.]?\s+(?:inc|llc|ltd|corp)\.?$/i, '').trim());
// 5.88: a records, document or self storage site is not data-center space ("Iron Mountain Records Storage", "Restore Records
// Management"). Matched on the NAME, and never when the name says data center: the same operators run real ones (AZP-1, FRA-1).
const RECORDS_NAME_RE = /\b(?:records?|documents?|files?|archives?)\s+(?:and\s+records?\s+)?(?:storage|management|cent(?:er|re))\b|\bdata\s*(?:&|and|\/)\s*records?\b|\b(?:vital|medical)\s+records\b|\b(?:self|mini)[\s-]?storage\b|\bstorage\s+units?\b/i;
const DATA_CENTER_NAME_RE = /\bdata\s*-?\s*cent(?:er|re)s?\b|\bcolo(?:cation)?\b/i;
export const recordsStorageRow = (r) => isObjRow(r) && RECORDS_NAME_RE.test(String(r.name || '')) && !DATA_CENTER_NAME_RE.test(String(r.name || ''));
/** Colocation rows with cloud operators' own sites and records-storage sites removed; the data-center rows as given when no
 *  leasable one is left. */
// 5.89 (Grok 2026-12-05): a row whose operator is undisclosed names no provider a buyer can call ("Undisclosed operator |
// Dean Lakes Data Center"), and a pipeline-stage row whose developer is undisclosed is a project, not space to lease; a
// leasable-colocation answer leaves both out. An operating site keeps its row whatever its developer field says.
const UNDISCLOSED_RE = /^(?:undisclosed|unknown|unnamed|confidential|n\/?a|tbd|none|null)\b/i;
const PIPELINE_STAGE_RE = /\b(?:plann|announc|construct|propos|develop|permit)/i;
export const undisclosedRow = (r) => isObjRow(r) && (UNDISCLOSED_RE.test(String(r.provider || r.operator || '').trim())
  || (UNDISCLOSED_RE.test(String(r.developer || '').trim()) && PIPELINE_STAGE_RE.test(String(r.status || ''))));
export function leasableRows(rows) {
  const all = (Array.isArray(rows) ? rows : []).filter((r) => isObjRow(r) && !recordsStorageRow(r));
  const keep = all.filter((r) => !selfBuildRow(r) && !undisclosedRow(r));
  return keep.length ? keep : all;
}
/** The same rows, leasable ones first, then cloud operators' own sites, then records storage; each group in its order. */
export function leasableFirst(rows) {
  if (!Array.isArray(rows)) return rows;
  const rank = (r) => (recordsStorageRow(r) ? 2 : selfBuildRow(r) ? 1 : 0);
  return rows.map((r, i) => [rank(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}
/** A facility search body ({data:[...]}) with its rows leasable first; any other body unchanged. */
export function withLeasableFirst(body) {
  return isObjRow(body) && Array.isArray(body.data) ? { ...body, data: leasableFirst(body.data) } : body;
}
/** Distinct operators of the rows, as a reader knows them: no cloud operator, no unknown, "QTS Realty Trust" and "QTS" once. */
export function distinctOperators(rows, short = (s) => s) {
  const GENERIC = /^(?:data|cent(?:er|re)s?|realty|trust|reit|communications|solutions|services|colocation|usa?|the|global)$/i;
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isObjRow(r) || selfBuildRow(r) || recordsStorageRow(r)) continue;
    const n = String(short(r.provider || r.operator || '') || '').replace(/\s+/g, ' ').trim();
    if (!n || /^(?:unknown|undisclosed|n\/?a|none|null|other|various)\b/i.test(n)) continue;
    const w = n.split(' ');
    const at = out.findIndex((o) => {
      const [a, b] = o.split(' ').length <= w.length ? [o.split(' '), w] : [w, o.split(' ')];
      return a.join(' ').toLowerCase() !== 'digital' && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase()) && b.slice(a.length).every((x) => GENERIC.test(x));
    });
    if (at < 0) out.push(n); else if (n.length < out[at].length) out[at] = n;
  }
  return out;
}
