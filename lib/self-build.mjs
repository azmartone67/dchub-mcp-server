// self-build.mjs: which facility rows a colocation buyer cannot lease (Grok daily LAND 2026-12-02, item 4: "Colocation
// options in Ashburn for 500 kW" listed the AWS US-East-1 campus). Pure; never throws.
const isObjRow = (r) => !!r && typeof r === 'object' && !Array.isArray(r);
// LAND 2026-12-02 item 4: a cloud operator's own campus is not space a colocation buyer can lease. Matched on the
// OPERATOR field only ("AWS" in a multi-tenant building's on-ramp list is not its operator).
const SELF_BUILD_RE = /^(?:amazon(?:\s+(?:web services|data services|aws|\.com).*)?|aws(?:\s.*)?|microsoft(?:\s.*)?|azure|google(?:\s.*)?|alphabet|meta(?:\s+(?:platforms|data cent(?:er|re)s?).*)?|facebook(?:\s.*)?|apple(?:\s+inc\.?)?|oracle(?:\s+(?:cloud|corporation|corp).*)?|xai|openai)$/i;
export const selfBuildRow = (r) => isObjRow(r) && SELF_BUILD_RE.test(String(r.provider || r.operator || '').replace(/[,.]?\s+(?:inc|llc|ltd|corp)\.?$/i, '').trim());
/** Colocation rows with cloud operators' own sites removed; the rows as given when nothing else is left. */
export function leasableRows(rows) {
  const all = (Array.isArray(rows) ? rows : []).filter(isObjRow);
  const keep = all.filter((r) => !selfBuildRow(r));
  return keep.length ? keep : all;
}
