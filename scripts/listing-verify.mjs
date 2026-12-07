#!/usr/bin/env node
// =============================================================================
// listing-verify — after a release, record what each live listing shows.
// -----------------------------------------------------------------------------
// WHY (2026-12-06). listing-sync asks the directories with an API to refresh;
// nothing recorded whether any listing actually moved to the new version. This
// writes that answer back into canonical/directories.json, per row.
//
// NO THIRD READER. The backend already reads every listing page every 6 hours
// (dchub-backend routes/mcp_standing_scan.py) and serves the result at
// GET /api/v1/mcp/standing (measured.directories.rows[].check.fields). This
// script reads that JSON and only maps it. It does not fetch listing pages.
//
// THREE STATES, per row whose file status is live:
//   in_sync     readable; version current or not shown; no retired endpoint;
//               no other tool count
//   stale       readable, and version behind, a retired endpoint, or another
//               tool count shown (stale_fields says which)
//   unreadable  the scan could not read the page (403, JS-only, timeout).
//               Never counted as stale, never as clean.
//
// FIELDS IT OWNS on each row (optional, added 2026-12-06): shows_version and
// last_verify {at, version_shown, state, stale_fields, release}. It never
// touches status, note, listing_url or any other field: those belong to the
// presence routine. bucket and sync are left for the coverage map to seed.
//
// The scan is only usable once it has judged the release: if its canon version
// is not this repo's version, nothing is written (the daily schedule retries).
//
//   node scripts/listing-verify.mjs           # report + listing-verify/stale.json
//   node scripts/listing-verify.mjs --write   # also rewrite canonical/directories.json
//   node scripts/listing-verify.mjs --mr      # write via a GitLab MR (LISTING_VERIFY_TOKEN)
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS_REL = 'canonical/directories.json';
const ORIGIN = (process.env.DCHUB_ORIGIN || 'https://dchub.cloud').replace(/\/+$/, '');
export const STANDING_URL = `${ORIGIN}/api/v1/mcp/standing`;
const GL_API = (process.env.CI_API_V4_URL || 'https://gitlab.com/api/v4').replace(/\/+$/, '');
const GL_PROJECT = process.env.CI_PROJECT_ID || '89688555';

/** One scan row -> {state, version_shown, shows_version, stale_fields}, or null when not judged. */
export function verdictForRow(row) {
  if (!row || row.file_status !== 'live') return null;
  const c = row.check || {};
  if (c.result === 'not_found') return null;           // a presence question, not a version one
  if (c.result !== 'live') return { state: 'unreadable', version_shown: null, shows_version: null, stale_fields: [] };
  const f = c.fields || {};
  const v = f.version || {};
  const stale = [];
  if (v.state === 'behind') stale.push('version');
  if (f.tools && f.tools.state === 'other_count') stale.push('tools');
  if (f.endpoint && Array.isArray(f.endpoint.retired) && f.endpoint.retired.length) stale.push('endpoint');
  return {
    state: stale.length ? 'stale' : 'in_sync',
    version_shown: v.shown || null,
    shows_version: v.state ? v.state !== 'not_shown' : null,
    stale_fields: stale,
  };
}

/** The standing payload judged against `version`: {ok, why, scanAt, verdicts: Map(id -> verdict)}. */
export function judgeScan(standing, version) {
  const d = standing?.measured?.directories;
  if (!d || !Array.isArray(d.rows)) return { ok: false, why: 'standing scan has no directory rows' };
  const canon = d.canon?.version;
  if (canon !== version) return { ok: false, why: `scan judged listings against ${canon || 'no version'}, repo is ${version}` };
  const verdicts = new Map();
  for (const r of d.rows) {
    const v = verdictForRow(r);
    if (v && r.id) verdicts.set(r.id, v);
  }
  return { ok: true, scanAt: d.as_of, verdicts };
}

/** directories.json with shows_version + last_verify set from verdicts. Returns {doc, changed}. */
export function applyVerdicts(doc, verdicts, scanAt, version) {
  const out = JSON.parse(JSON.stringify(doc));
  const changed = [];
  for (const row of out.directories || []) {
    const v = verdicts.get(row.id);
    if (!v) continue;
    const prev = row.last_verify || {};
    // The same reading for the same release is not a change (keeps re-runs quiet).
    if (prev.release === version && prev.state === v.state && prev.version_shown === v.version_shown
        && JSON.stringify(prev.stale_fields || []) === JSON.stringify(v.stale_fields)
        && (v.shows_version == null || row.shows_version === v.shows_version)) continue;
    if (v.shows_version != null) row.shows_version = v.shows_version;
    row.last_verify = { at: scanAt, version_shown: v.version_shown, state: v.state, stale_fields: v.stale_fields, release: version };
    changed.push(row.id);
  }
  return { doc: out, changed };
}

export function staleReport(verdicts, version) {
  const by = { stale: [], unreadable: [], in_sync: [] };
  for (const [id, v] of verdicts) by[v.state].push({ id, version_shown: v.version_shown, stale_fields: v.stale_fields });
  return { release: version, counts: Object.fromEntries(Object.entries(by).map(([k, a]) => [k, a.length])), ...by };
}

const serialize = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

async function gl(method, p, token, body) {
  const r = await fetch(`${GL_API}/projects/${GL_PROJECT}${p}`, {
    method,
    headers: { 'PRIVATE-TOKEN': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, json };
}

/** One branch + MR per release: bot/listing-verify-<version>. Never force-pushes. */
async function landViaMr(judged, version, token, log) {
  const branch = `bot/listing-verify-${version}`;
  const file = encodeURIComponent(DIRS_REL);
  const b = await gl('GET', `/repository/branches/${encodeURIComponent(branch)}`, token);
  const exists = b.status === 200;
  const ref = exists ? branch : 'main';
  const raw = await fetch(`${GL_API}/projects/${GL_PROJECT}/repository/files/${file}/raw?ref=${encodeURIComponent(ref)}`, {
    headers: { 'PRIVATE-TOKEN': token }, signal: AbortSignal.timeout(30000) });
  if (!raw.ok) { log(`listing-verify: could not read ${DIRS_REL} at ${ref} (HTTP ${raw.status}); nothing written`); return 1; }
  const base = JSON.parse(await raw.text());
  const { doc, changed } = applyVerdicts(base, judged.verdicts, judged.scanAt, version);
  if (!changed.length) { log(`listing-verify: ${ref} already records this reading; nothing to commit`); return 0; }
  const c = await gl('POST', '/repository/commits', token, {
    branch, ...(exists ? {} : { start_branch: 'main' }),
    commit_message: `listing-verify: record listing state after v${version}\n\nOnly canonical/directories.json: shows_version and last_verify on ${changed.length} rows.`,
    actions: [{ action: 'update', file_path: DIRS_REL, content: serialize(doc) }],
  });
  if (c.status !== 201) { log(`listing-verify: commit to ${branch} failed (HTTP ${c.status})`); return 1; }
  const stale = [...judged.verdicts.values()].filter((v) => v.state === 'stale').length;
  // Draft: a ready MR starts the mr-gate pipeline (lean CI, owner 12-02); the owner or the
  // sessions ship marks it ready.
  const title = `Draft: listing-verify: ${stale} stale after v${version}`;
  const open = await gl('GET', `/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`, token);
  const mr = Array.isArray(open.json) && open.json[0];
  if (mr) {
    await gl('PUT', `/merge_requests/${mr.iid}`, token, { title });
    log(`listing-verify: updated !${mr.iid} (${title})`);
  } else {
    const m = await gl('POST', '/merge_requests', token, {
      source_branch: branch, target_branch: 'main', title, remove_source_branch: true,
      description: 'Written by the listing-verify CI job from the /mcp-standing scan. Touches only canonical/directories.json (shows_version, last_verify).',
    });
    log(m.status === 201 ? `listing-verify: opened !${m.json.iid} (${title})` : `listing-verify: MR open failed (HTTP ${m.status})`);
    if (m.status !== 201) return 1;
  }
  return 0;
}

export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  let standing;
  try {
    const r = await fetch(STANDING_URL, { headers: { 'X-DCHub-QA': '1' }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) { log(`listing-verify: ${STANDING_URL} answered HTTP ${r.status}; nothing judged`); return 0; }
    standing = await r.json();
  } catch (e) { log(`listing-verify: could not read the standing scan (${e.name}); nothing judged`); return 0; }
  const judged = judgeScan(standing, version);
  if (!judged.ok) { log(`listing-verify: skipped: ${judged.why} (the daily schedule retries)`); return 0; }
  const report = staleReport(judged.verdicts, version);
  fs.mkdirSync(path.join(ROOT, 'listing-verify'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'listing-verify/stale.json'), `${JSON.stringify(report, null, 2)}\n`);
  log(`listing-verify: v${version}, scan ${judged.scanAt}: ${JSON.stringify(report.counts)}`);
  for (const s of report.stale) log(`  stale ${s.id}: ${s.stale_fields.join(',')}${s.version_shown ? ` (shows ${s.version_shown})` : ''}`);
  if (argv.includes('--mr')) {
    const token = String(env.LISTING_VERIFY_TOKEN || '').trim();
    if (!token) { log('listing-verify: skipped write-back: LISTING_VERIFY_TOKEN is not set'); return 0; }
    return landViaMr(judged, version, token, log);
  }
  if (argv.includes('--write')) {
    const p = path.join(ROOT, DIRS_REL);
    const { doc, changed } = applyVerdicts(JSON.parse(fs.readFileSync(p, 'utf8')), judged.verdicts, judged.scanAt, version);
    if (changed.length) fs.writeFileSync(p, serialize(doc));
    log(`listing-verify: ${changed.length} rows updated in ${DIRS_REL}`);
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then((code) => process.exit(code));
}
