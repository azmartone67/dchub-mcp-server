// county-ttp.mjs: get_refined_queue's county time_to_power block in MCP answers (Grok stay-ahead 2026-11-28, item 8).
//
// The backend (dchub-backend util/county_ttp.py) ranks ERCOT counties by the median months COMPLETED generation
// projects took from queue entry to ERCOT's approval to synchronize, with p25/p75, the completed-project count, the
// queued MW, source and as_of; a county under min_sample completed projects carries the ISO figure, labelled
// iso_fallback. This server reads the backend with X-Internal-Key, so the block arrives whole for every caller:
//   * maskCountyTtp(payload, full): below full access the month figures and queued MW go null and the counties are
//     listed by name, unranked (an order sorted by a withheld figure gives it away). The backend's own REST preview
//     does the same (routes/interconnection_queues._refined_tease).
//   * countyTtpEvidence(p): the answer lines for a power-timing plan: the fastest measured counties by median months
//     (never by queued MW), the fallback rule, and the generation-not-load line.
// PURE: no I/O, never throws.

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const MONTH_FIELDS = ['median_months', 'p25_months', 'p75_months', 'queued_mw'];
export const RANKING_WITHHELD = 'The ranking by median months is withheld at this access level.';
export const TOP_COUNTIES = 5;
// The fallback list is the counties with the most queued MW: its membership gives the withheld MW away.
export const FALLBACK_WITHHELD = 'Which counties carry the ISO-wide figure, and their queued MW, is withheld at '
  + 'this access level; counties_iso_fallback_total counts them.';

export function maskCountyTtp(payload, full) {
  try {
    if (full || !isObj(payload) || !isObj(payload.time_to_power)) return payload;
    const b = payload.time_to_power;
    const strip = (r) => { const o = { ...r }; for (const f of MONTH_FIELDS) if (f in o) o[f] = null; delete o.rank; return o; };
    const counties = (Array.isArray(b.counties) ? b.counties : []).map(strip)
      .sort((x, y) => String(x.county || '').localeCompare(String(y.county || '')));
    const out = { ...b, counties, ranked_by: null, ranking_note: RANKING_WITHHELD,
      counties_iso_fallback: [], counties_iso_fallback_note: FALLBACK_WITHHELD,
      counties_iso_fallback_total: num(b.counties_iso_fallback_total)
        ?? (Array.isArray(b.counties_iso_fallback) ? b.counties_iso_fallback.length : 0) };
    if (isObj(b.iso_figure)) out.iso_figure = { ...b.iso_figure, median_months: null, p25_months: null, p75_months: null };
    if (Array.isArray(b.other_isos)) out.other_isos = b.other_isos.map((r) => ({ ...r, median_months: null }));
    return { ...payload, time_to_power: out };
  } catch (_e) { return payload; }
}

// Lines for intent_answer.evidence (first is the lead fact). [] when there is no block.
export function countyTtpEvidence(p) {
  try {
    const b = isObj(p) && isObj(p.time_to_power) ? p.time_to_power : null;
    if (!b) return [];
    const rows = Array.isArray(b.counties) ? b.counties : [];
    const d = b.as_of ? `, as of ${String(b.as_of).slice(0, 10)}` : '';
    const src = `${b.source || 'ERCOTQueue'}${d}`;
    const lines = [];
    const ranked = rows.filter((r) => num(r.median_months) != null && num(r.rank) != null)
      .sort((x, y) => x.rank - y.rank).slice(0, TOP_COUNTIES);
    if (ranked.length) {
      const parts = ranked.map((r) => `${r.county} ${r.median_months} months (p25-p75 ${r.p25_months}-${r.p75_months}, `
        + `${r.completed_projects} completed${num(r.queued_mw) != null ? `, ${Math.round(r.queued_mw).toLocaleString('en-US')} MW queued` : ''})`);
      lines.push(`Fastest ${b.iso || 'ERCOT'} counties by median months from queue entry to grid sync, completed projects: `
        + `${parts.join('; ')} (${src}).`);
    } else if (rows.length) {
      lines.push(`${rows.length} ${b.iso || 'ERCOT'} count${rows.length === 1 ? 'y has' : 'ies have'} enough completed projects for a `
        + `county figure (${rows.map((r) => r.county).join(', ')}); ${b.ranking_note || 'the months are withheld at this access level.'} (${src}).`);
    }
    const fbN = num(b.counties_iso_fallback_total) ?? (Array.isArray(b.counties_iso_fallback) ? b.counties_iso_fallback.length : 0);
    const iso = isObj(b.iso_figure) ? b.iso_figure : null;
    if (fbN) {
      lines.push(`${fbN} other count${fbN === 1 ? 'y has' : 'ies have'} fewer than ${b.min_sample} completed projects, so ${fbN === 1 ? 'it carries' : 'they carry'} the `
        + `${b.iso || 'ERCOT'}-wide figure${iso && num(iso.median_months) != null ? ` (median ${iso.median_months} months over ${iso.completed_projects} completed projects)` : ''} instead of ${fbN === 1 ? 'its' : 'their'} own.`);
    }
    if (b.basis_note) lines.push(String(b.basis_note));
    return lines;
  } catch (_e) { return []; }
}
