// queue-fact-file-dates-1201.test.mjs — QA Reno P2 / Grok GDL item 8 (2026-12-01): the get_refined_queue FACT text
// (execute_plan evidence + facts[], the NV / AZ "requests from the CAISO queue file located in ..." line) names CAISO's
// newest and oldest source-file dates, not "(as of 2026-07-16; ...)" alone. as_of stays the oldest date.
import { it, expect } from 'vitest';
import { refinedQueueFacts } from '../lib/plan-step-facts.mjs';
import { queueFileDatesText, queueFileDatesClause } from '../lib/queue-file-dates.mjs';
import { queueFileDatesClause as reexported } from '../lib/cross-domain-answer.mjs';

const OLD_URL = 'https://www.caiso.com/documents/cluster-15-interconnection-requests.xlsx';
// get_refined_queue state=NV, read live 2026-12-01 (trimmed).
const STALENESS = { stale_after_days: 45, stale_isos: { CAISO: { age_days: 138, newest_file_date: '2026-11-30T09:03:09+00:00',
  oldest_file: { file_date: '2026-07-16T21:57:50+00:00', url: OLD_URL }, source_as_of: '2026-07-16T21:57:50+00:00', stale: true } } };
const nv = (extra = {}) => ({ ok: true, count_total_matching: 53, filters_applied: { iso: null, state: 'NV', status: 'active' },
  freshness_by_iso: { CAISO: { source_as_of: '2026-07-16T21:57:50+00:00' } }, summary: { by_iso: { CAISO: 53 } },
  results: [{ iso: 'CAISO', state: 'NV' }], ...extra });
const FILES = 'CAISO source files: newest dated 2026-11-30, oldest cluster-15-interconnection-requests.xlsx dated 2026-07-16';

it('the NV foreign-queue fact names both CAISO file dates and keeps as_of the oldest', () => {
  const f = refinedQueueFacts(nv({ source_staleness: STALENESS }))[0];
  expect(f._coverage).toBe('foreign');
  expect(f.text).toContain(`(${FILES}; a request count, not MW or headroom).`);
  expect(f.text).not.toContain('(as of 2026-07-16;');
  expect(f.as_of).toBe('2026-07-16');
});

it('without a staleness block the NV fact is as before', () => {
  const f = refinedQueueFacts(nv())[0];
  expect(f.text).toMatch(/\(as of 2026-07-16; a request count, not MW or headroom\)\.$/);
  expect(f.text).not.toContain('source files:');
});

it('an ISO-filtered CAISO slice names both file dates in place of "CAISO queue file, as of"', () => {
  const f = refinedQueueFacts(nv({ filters_applied: { iso: 'CAISO', state: 'CA', status: 'active' }, source_staleness: STALENESS }))[0];
  expect(f.text).toContain(`(${FILES}; a request count, not MW or headroom).`);
  expect(f.text).not.toContain('CAISO queue file, as of');
  expect(f.as_of).toBe('2026-07-16');
});

it('a staleness block for another ISO does not change a PJM slice', () => {
  const f = refinedQueueFacts({ count_total_matching: 175, filters_applied: { iso: 'PJM', state: 'OH', status: 'active' },
    freshness_by_iso: { PJM: { source_as_of: '2026-11-17' } }, source_staleness: { stale_isos: { CAISO: STALENESS.stale_isos.CAISO, MISO: {} } } })[0];
  expect(f.text).toContain('(PJM queue file, as of 2026-11-17; a request count');
});

it('text and clause agree; cross-domain-answer still exports the clause', () => {
  expect(queueFileDatesText({ source_staleness: STALENESS }, 'CAISO')).toBe(FILES);
  expect(queueFileDatesClause({ source_staleness: STALENESS }, 'CAISO')).toBe(` (${FILES})`);
  expect(reexported).toBe(queueFileDatesClause);
  expect(queueFileDatesText({ source_staleness: { stale_isos: { CAISO: { newest_file_date: '2026-07-16', oldest_file: { file_date: '2026-07-16' } } } } }, 'CAISO')).toBe(null);
});

it('a slice whose rows span two ISOs keeps the oldest-date wording even with one ISO flagged stale', () => {
  const f = refinedQueueFacts({ count_total_matching: 40, filters_applied: { iso: null, state: 'OR', status: 'active' },
    freshness_by_iso: { CAISO: { source_as_of: '2026-07-16' }, SPP: { source_as_of: '2026-11-20' } },
    summary: { by_iso: { CAISO: 20, SPP: 20 } }, source_staleness: STALENESS })[0];
  expect(f.text).not.toContain('source files:');
  expect(f.text).toContain('as of 2026-07-16');
});
