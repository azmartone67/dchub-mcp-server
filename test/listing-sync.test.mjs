// listing-sync + listing-verify (2026-12-06): the GitLab listing-sync stage.
// Offline: pure helpers only, no network.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gate, switchName, context7Outcome, versionCarryingRows, TARGETS, CONTEXT7_LIBRARY } from '../scripts/listing-sync.mjs';
import { verdictForRow, judgeScan, applyVerdicts, staleReport } from '../scripts/listing-verify.mjs';

const SYNC_SRC = readFileSync(new URL('../scripts/listing-sync.mjs', import.meta.url), 'utf8');

describe('listing-sync gate', () => {
  it('every target is off by default', () => {
    for (const t of TARGETS) expect(gate(t, {})).toMatch(/^switch off/);
  });
  it('a switch on without its key does not run, and never reads as refreshed', () => {
    expect(gate('context7', { LISTING_SYNC_CONTEXT7: '1' })).toMatch(/CONTEXT7_API_KEY is not set; not refreshed/);
    expect(gate('agentforge', { LISTING_SYNC_AGENTFORGE: '1' })).toMatch(/AGENTFORGE_API_KEY is not set; not refreshed/);
  });
  it('runs only with switch and key', () => {
    expect(gate('context7', { LISTING_SYNC_CONTEXT7: '1', CONTEXT7_API_KEY: 'k' })).toBeNull();
    expect(gate('list-prs', { LISTING_SYNC_LIST_PRS: '1' })).toBeNull();
  });
  it('refuses an AgentForge recreate in CI (a second listing)', () => {
    expect(gate('agentforge', { LISTING_SYNC_AGENTFORGE: '1', AGENTFORGE_API_KEY: 'k', AGENTFORGE_SERVER_ID: 'id', AGENTFORGE_RECREATE: '1' })).toMatch(/refused/);
  });
  it('never creates an AgentForge listing: no pinned id, no run (12-06 duplicate)', () => {
    expect(gate('agentforge', { LISTING_SYNC_AGENTFORGE: '1', AGENTFORGE_API_KEY: 'k' })).toMatch(/AGENTFORGE_SERVER_ID is not set/);
    expect(gate('agentforge', { LISTING_SYNC_AGENTFORGE: '1', AGENTFORGE_API_KEY: 'k', AGENTFORGE_SERVER_ID: ' ' })).toMatch(/AGENTFORGE_SERVER_ID is not set/);
    expect(gate('agentforge', { LISTING_SYNC_AGENTFORGE: '1', AGENTFORGE_API_KEY: 'k', AGENTFORGE_SERVER_ID: '905fc1bd' })).toBeNull();
  });
  it('switch names', () => {
    expect(switchName('list-prs')).toBe('LISTING_SYNC_LIST_PRS');
  });
});

describe('listing-sync stays off GitHub (owner 2026-12-06: GitHub frozen)', () => {
  it('refreshes only the dchub.cloud llms.txt library on Context7', () => {
    expect(CONTEXT7_LIBRARY).toBe('/llmstxt/dchub_cloud_llms_txt');
    expect(SYNC_SRC).not.toMatch(/['"`]\/azmartone67\/dchub-mcp-server/);
  });
  it('calls no GitHub host', () => {
    expect(SYNC_SRC).not.toMatch(/api\.github\.com|github\.com\/[a-z]/i);
  });
});

describe('context7Outcome', () => {
  it('maps the documented answers', () => {
    expect(context7Outcome(200, {})).toBe('requested');
    expect(context7Outcome(429, null)).toBe('rate_limited');
    expect(context7Outcome(400, { error: 'too-early' })).toBe('too_early');
    expect(context7Outcome(400, null)).toBe('failed');
    expect(context7Outcome(500, {})).toBe('failed');
  });
});

describe('list-prs', () => {
  it('no row carries a version today', () => {
    const dirs = JSON.parse(readFileSync(new URL('../canonical/directories.json', import.meta.url), 'utf8'));
    expect(versionCarryingRows(dirs)).toEqual([]);
    expect(versionCarryingRows({ directories: [{ id: 'x', carries_version: true }] })).toHaveLength(1);
  });
});

const row = (id, check, file_status = 'live') => ({ id, file_status, check });
const fields = (version, tools = 'not_shown', retired = []) => ({ version, tools: { state: tools }, endpoint: { retired, state: 'ok' } });

describe('listing-verify verdicts', () => {
  it('unreadable is never stale and never clean', () => {
    expect(verdictForRow(row('a', { result: 'unreadable' })).state).toBe('unreadable');
    expect(verdictForRow(row('a', null)).state).toBe('unreadable');
  });
  it('behind version, other tool count, retired endpoint are stale fields', () => {
    const v = verdictForRow(row('a', { result: 'live', fields: fields({ shown: '2.12.67', state: 'behind' }, 'other_count', ['/mcp/registry']) }));
    expect(v).toEqual({ state: 'stale', version_shown: '2.12.67', shows_version: true, stale_fields: ['version', 'tools', 'endpoint'] });
  });
  it('current or not shown is in_sync', () => {
    expect(verdictForRow(row('a', { result: 'live', fields: fields({ shown: '2.12.69', state: 'current' }) })).state).toBe('in_sync');
    expect(verdictForRow(row('a', { result: 'live', fields: fields({ shown: null, state: 'not_shown' }) })).shows_version).toBe(false);
  });
  it('rows not live in the file, and not_found reads, are not judged', () => {
    expect(verdictForRow(row('a', { result: 'live' }, 'pending'))).toBeNull();
    expect(verdictForRow(row('a', { result: 'not_found' }))).toBeNull();
  });
});

describe('listing-verify scan and write-back', () => {
  const standing = (canon) => ({ measured: { directories: { as_of: '2026-12-06T20:00:00Z', canon: { version: canon },
    rows: [row('glama', { result: 'live', fields: fields({ shown: '2.12.68', state: 'behind' }) }), row('x', { result: 'unreadable' })] } } });

  it('writes nothing when the scan has not judged this release', () => {
    expect(judgeScan(standing('2.12.68'), '2.12.69')).toMatchObject({ ok: false });
  });

  it('sets only shows_version and last_verify, and a re-run changes nothing', () => {
    const j = judgeScan(standing('2.12.69'), '2.12.69');
    const doc = { directories: [{ id: 'glama', status: 'live', note: 'n', listing_url: 'https://g' }, { id: 'x', status: 'live' }, { id: 'y', status: 'pending' }] };
    const a = applyVerdicts(doc, j.verdicts, j.scanAt, '2.12.69');
    expect(a.changed).toEqual(['glama', 'x']);
    expect(a.doc.directories[0]).toEqual({ id: 'glama', status: 'live', note: 'n', listing_url: 'https://g', shows_version: true,
      last_verify: { at: '2026-12-06T20:00:00Z', version_shown: '2.12.68', state: 'stale', stale_fields: ['version'], release: '2.12.69' } });
    expect(a.doc.directories[1].last_verify.state).toBe('unreadable');
    expect(a.doc.directories[1]).not.toHaveProperty('shows_version');
    expect(a.doc.directories[2]).toEqual({ id: 'y', status: 'pending' });
    expect(doc.directories[0]).not.toHaveProperty('last_verify');   // input untouched
    expect(applyVerdicts(a.doc, j.verdicts, j.scanAt, '2.12.69').changed).toEqual([]);
  });

  it('stale report groups by state', () => {
    const j = judgeScan(standing('2.12.69'), '2.12.69');
    expect(staleReport(j.verdicts, '2.12.69').counts).toEqual({ stale: 1, unreadable: 1, in_sync: 0 });
  });
});
