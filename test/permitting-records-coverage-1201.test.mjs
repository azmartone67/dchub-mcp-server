// permitting-records-coverage-1201.test.mjs — dec-morat (2026-12-01), pure: lib/permitting-answer.mjs builds one record
// shape per row, lists every row with status, date and source URL, says a preview read as rows shown, keeps "none on
// record" apart from "not covered" with the layers' ages, and answers a rezoning-vote ask without saying "none".
// Rows mirror the live /api/v1/permitting/intel shape (2026-12-01). E2E: permitting-records-coverage-e2e-1201.test.mjs.
import { it, expect, beforeAll, afterAll, vi } from 'vitest';
import { buildPermittingAnswer, permittingAsk, permittingSequence, zoningVoteAsk, permittingRecord } from '../lib/permitting-answer.mjs';

const ex = (step, cls, st, result) => ({ step, tool: 'get_permitting_intel', args: { class: cls, state: st }, status: 'executed', result });
const R = (o) => ({ as_of_basis: 'source_publish_date', country: 'US', row_status: 'published', source_url_status: 'resolved', market_slug: null, stance: null, ...o });
const TX = [
  R({ id: 3770, class: 'moratorium', jurisdiction: 'Fort Worth', state: 'TX', stage: 'speculative', scope: 'local', as_of: '2026-11-12', effective_date: '2026-11',
    detail: 'Speculative — Fort Worth City Council has held discussions about a data center moratorium (not yet enacted).', source_url: 'https://www.wfaa.com/fw' }),
  R({ id: 2802, class: 'moratorium', jurisdiction: 'Denton', state: 'TX', stage: 'proposed', scope: 'local', as_of: '2026-10-28', effective_date: '2026-10', source_url: 'https://communityimpact.com/denton' }),
  R({ id: 2700, class: 'moratorium', jurisdiction: 'Brownsville', state: 'TX', stage: 'proposed', scope: 'local', as_of: '2026-10-08', effective_date: '2026-10', source_url: 'https://texasborderbusiness.com/brownsville' }),
  R({ id: 2600, class: 'moratorium', jurisdiction: 'San Antonio', state: 'TX', stage: 'proposed', scope: 'local', as_of: '2026-08-25', effective_date: '2026-08', source_url: 'https://www.sa.gov/news' }),
];
const VA = [
  R({ id: 3990, class: 'moratorium', jurisdiction: 'Loudoun County', state: 'VA', stage: 'enacted', scope: 'local', as_of: '2026-11-18', effective_date: '2026-11-17',
    detail: 'Enacted — Loudoun County supervisors voted 7-1-1 on 2026-11-17 for a 12-month pause.', source_url: 'https://www.loudounnow.com/pause' }),
  R({ id: 3900, class: 'moratorium', jurisdiction: 'Virginia (statewide)', state: 'VA', stage: 'speculative', scope: 'statewide', as_of: '2026-11-12', effective_date: '2026-11', source_url: 'https://wjla.com/va' }),
];
const LS = [
  R({ id: 4426, class: 'local_sentiment', jurisdiction: 'Loudoun County', state: 'VA', stance: 'opposed', as_of: '2026-11-24', title: 'Loudoun Faces Lawsuit For Rejecting 2 Data Centers', source_url: 'https://www.bisnow.com/loudoun' }),
  R({ id: 4300, class: 'local_sentiment', jurisdiction: 'Botetourt County', state: 'VA', stance: 'opposed', as_of: '2026-11-23', title: 'Botetourt ruling', source_url: 'https://example.org/b' }),
];
const full = (records) => ({ ok: true, count: records.length, records, page: { total: records.length },
  review_backlog: { unreviewed_candidates: 6, newest_candidate_as_of: '2026-11-22' } });
const LEG = { ok: true, class: 'legislation', loaded: false, count: null, bills: [] };
const Z0 = { ok: true, count: 0, records: [], page: { total: 0 } };
const tx = (mor = full(TX)) => buildPermittingAnswer({ intent: 'Which Texas jurisdictions have a data center moratorium?', intent_class: 'permitting' },
  [ex(1, 'moratorium', 'TX', mor), ex(2, 'legislation', 'TX', LEG), ex(3, 'zoning', 'TX', Z0)]);
const LOUDOUN = 'Any data center rezoning votes in Loudoun County, VA?';
const va = (ls = full(LS)) => buildPermittingAnswer({ intent: LOUDOUN, intent_class: 'permitting' },
  [ex(1, 'moratorium', 'VA', full(VA)), ex(2, 'legislation', 'VA', LEG), ex(3, 'zoning', 'VA', Z0)].concat(ls ? [ex(4, 'local_sentiment', 'VA', ls)] : []));

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01T18:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });

it('lists every row newest-first with status, source date and its own source URL (not only a named one)', () => {
  const h = tx().headline;
  const order = ['Fort Worth, TX (speculative, as of 2026-11-12) https://www.wfaa.com/fw', 'Denton, TX (proposed, as of 2026-10-28) https://communityimpact.com/denton',
    'Brownsville, TX (proposed, as of 2026-10-08) https://texasborderbusiness.com/brownsville', 'San Antonio, TX (proposed, as of 2026-08-25) https://www.sa.gov/news'];
  let at = -1;
  for (const s of order) { const i = h.indexOf(s); expect(i).toBeGreaterThan(at); at = i; }
});

it('records[]: one shape per row, mapped from the backend, null where the row has nothing', () => {
  const r = tx().records;
  expect(r).toHaveLength(4);
  expect(r[0]).toEqual({ jurisdiction: { name: 'Fort Worth', level: null, state: 'TX' }, kind: 'moratorium', status: 'speculative', status_basis: 'stage',
    action_date: null, action_date_basis: null, effective_date: '2026-11', scheduled_end_date: null,
    scope: 'Speculative — Fort Worth City Council has held discussions about a data center moratorium (not yet enacted).', scope_extent: 'local',
    title: null, source_url: 'https://www.wfaa.com/fw', source_url_status: 'resolved', source_type: 'article', as_of: '2026-11-12',
    as_of_basis: 'source_publish_date', linked_project: null, market_slug: null, id: 3770 });
  expect(r[3].source_type).toBe('government_page');
  expect(permittingRecord(VA[0])).toMatchObject({ jurisdiction: { name: 'Loudoun County', level: 'county' }, action_date: '2026-11-17', action_date_basis: 'detail', effective_date: '2026-11-17' });
  expect(permittingRecord(VA[1]).jurisdiction).toEqual({ name: 'Virginia', level: 'state', state: 'VA' });
});

it('a preview read (count null) is said as rows shown, never as the number on record', () => {
  const a = tx({ ok: true, count: null, records: TX.slice(0, 3), page: { total: null } });
  expect(a.headline).toMatch(/^3 data-center moratorium records in TX shown in this preview \(the full count is withheld\)/);
  expect(a.headline).not.toMatch(/records on record/);
  expect(a.coverage[0]).toMatchObject({ layer: 'moratorium', on_record: null, rows_shown: 3 });
});

it('coverage keeps none-on-record apart from not-covered and names each layer age', () => {
  const a = tx();
  expect(a.headline).toContain('Coverage: moratorium records: newest 2026-11-12 (19 days old); zoning records: none on record for TX; bill status: not covered (feed not loaded).');
  expect(a.coverage.map((c) => [c.layer, c.status])).toEqual([['moratorium', 'on_record'], ['zoning', 'none_on_record'], ['legislation', 'not_covered']]);
  expect(a.coverage[0]).toMatchObject({ on_record: 4, age_days: 19, unreviewed_candidates: 6, newest_candidate_as_of: '2026-11-22' });
});

it('a rezoning-vote ask routes to permitting and reads local reports', () => {
  expect(permittingAsk(LOUDOUN)).toBe('weak');
  expect(zoningVoteAsk(LOUDOUN)).toBe(true);
  expect(zoningVoteAsk('Which Texas jurisdictions have a data center moratorium?')).toBe(false);
  expect(permittingSequence('VA', { votes: true }).map((s) => s.args_hint.class)).toEqual(['moratorium', 'legislation', 'zoning', 'local_sentiment']);
  expect(permittingSequence('VA').map((s) => s.args_hint.class)).toEqual(['moratorium', 'legislation', 'zoning']);
});

it('Loudoun rezoning votes: says vote coverage is missing (not none), then the dated local reports for Loudoun only', () => {
  const a = va();
  expect(a.headline).toMatch(/^DC Hub does not track zoning or rezoning votes as their own dated records, so it cannot list votes for Loudoun County, VA: that is missing coverage, not a finding that no vote took place\./);
  expect(a.headline).toContain('2026-11-24: Loudoun Faces Lawsuit For Rejecting 2 Data Centers (opposed) https://www.bisnow.com/loudoun');
  expect(a.headline).not.toContain('Botetourt');
  expect(a.headline).toContain('zoning votes: not covered (not kept as records)');
  expect(a.coverage.find((c) => c.layer === 'zoning_votes').status).toBe('not_covered');
  expect(a.records.some((r) => r.kind === 'local_sentiment' && r.jurisdiction.name === 'Loudoun County')).toBe(true);
  // A preview with no Loudoun row among the rows shown is not "none on file".
  const p = va({ ok: true, count: null, records: [LS[1]], page: { total: null } });
  expect(p.headline).toContain('No dated local report for Loudoun County, VA is among the rows shown in this preview.');
  expect(p.coverage.find((c) => c.layer === 'local_reports').status).toBe('unknown');
});
