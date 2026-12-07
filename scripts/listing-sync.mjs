#!/usr/bin/env node
// =============================================================================
// listing-sync — refresh the directory listings that have an API, after a release.
// -----------------------------------------------------------------------------
// WHY (2026-12-06, owner: "every mcp agent presence needs to be automatically
// updated through gitlab or you"). The GitHub lanes that did this
// (context7-refresh.yml, agentforge-sync.yml, ...) live on the frozen GitHub
// mirror and no longer run. This is the GitLab half: ci-config mcp.yml runs it
// in the `listing-sync` stage after publish, and on the daily publish schedule.
//
// GitHub stays frozen (owner, 2026-12-06 17:40 MST): nothing here pushes to,
// releases on, or calls GitHub. Listings that only read the GitHub mirror are
// re-pointed by hand, not from CI.
//
// EVERY TARGET IS OFF UNTIL THE OWNER TURNS IT ON. Each one has its own switch
// (LISTING_SYNC_<TARGET>=1) and its own key. A switch at 0, a missing key, or a
// target that already shows this version prints one `skipped: <reason>` line
// and exits 0. A run never reads as a refresh that did not happen: those lines
// say "not refreshed". Re-running right after a success changes nothing.
//
// Targets:
//   context7    POST https://context7.com/api/v1/refresh for the llms.txt library
//               served from dchub.cloud. NOT the GitHub library, which reads the
//               frozen mirror. Key CONTEXT7_API_KEY.
//   agentforge  node scripts/agentforge-sync.mjs (GitLab source_url, no pricing).
//               Never with AGENTFORGE_RECREATE: a recreate makes a second
//               listing. Key AGENTFORGE_API_KEY, and AGENTFORGE_SERVER_ID must
//               pin the listing: without it the run is refused (it once POSTed a
//               duplicate when the lookup missed ours).
//   list-prs    dry run only: list rows in canonical/directories.json marked
//               carries_version whose entry would need a version edit. Zero rows
//               carry one today. Opening PRs is not built (it needs GitHub).
//
// No LobeHub target: its market CLI publish needs a browser login, so it stays
// a manual step (owner or bot). No Smithery target: its publish API shut
// 2026-10-31. No Glama target: no documented sync API.
//
//   node scripts/listing-sync.mjs              # every target, each on its switch
//   node scripts/listing-sync.mjs context7     # one target
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const CONTEXT7_LIBRARY = '/llmstxt/dchub_cloud_llms_txt';
export const CONTEXT7_REFRESH = 'https://context7.com/api/v1/refresh';
export const CONTEXT7_SEARCH = 'https://context7.com/api/v2/libs/search';
export const TARGETS = ['context7', 'agentforge', 'list-prs'];

/** LISTING_SYNC_CONTEXT7, LISTING_SYNC_AGENTFORGE, LISTING_SYNC_LIST_PRS */
export const switchName = (t) => `LISTING_SYNC_${t.toUpperCase().replace(/-/g, '_')}`;

export function repoVersion(root = ROOT) {
  return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
}

/** Why a target must not run, or null when it may. Pure: env is a plain object. */
export function gate(target, env) {
  if (!TARGETS.includes(target)) return `unknown target ${target}`;
  if (String(env[switchName(target)] ?? '0').trim() !== '1') return `switch off (${switchName(target)} is not 1)`;
  if (target === 'context7' && !String(env.CONTEXT7_API_KEY ?? '').trim()) return 'CONTEXT7_API_KEY is not set; not refreshed';
  if (target === 'agentforge') {
    if (!String(env.AGENTFORGE_API_KEY ?? '').trim()) return 'AGENTFORGE_API_KEY is not set; not refreshed';
    if (String(env.AGENTFORGE_RECREATE ?? '') === '1') return 'AGENTFORGE_RECREATE=1 is refused in CI (a recreate makes a second listing)';
    // 2026-12-06: with no pinned id the lookup missed listing 905fc1bd and POSTed a
    // duplicate public listing (deleted the same hour). CI only ever updates the
    // pinned listing; creating one is a person's call.
    if (!String(env.AGENTFORGE_SERVER_ID ?? '').trim()) return 'AGENTFORGE_SERVER_ID is not set; refusing to look up or create a listing from CI; not refreshed';
  }
  return null;
}

/** Context7's answer to a refresh, as one of: requested | too_early | rate_limited | failed. */
export function context7Outcome(status, body) {
  if (status >= 200 && status < 300) return 'requested';
  if (status === 429) return 'rate_limited';
  // One refresh per library every 10 days: 400 {"error":"too-early"} needs no action.
  if (status === 400 && body && typeof body === 'object' && body.error === 'too-early') return 'too_early';
  return 'failed';
}

/** Rows that carry a DC Hub version in a list entry and so would need a PR. */
export function versionCarryingRows(dirs) {
  return (dirs?.directories || []).filter((r) => r && r.carries_version === true);
}

async function runContext7(env, log) {
  const key = String(env.CONTEXT7_API_KEY).trim();
  let status = 0; let body = null;
  try {
    const r = await fetch(CONTEXT7_REFRESH, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ libraryName: CONTEXT7_LIBRARY }),
      signal: AbortSignal.timeout(30000),
    });
    status = r.status;
    try { body = await r.json(); } catch { body = null; }
  } catch (e) { log(`context7: request failed (${e.name}); not refreshed`); return 1; }
  const out = context7Outcome(status, body);
  log(`context7: ${CONTEXT7_LIBRARY} HTTP ${status} -> ${out}`);
  // Read-back is informational: the refresh runs in the background.
  try {
    const u = `${CONTEXT7_SEARCH}?${new URLSearchParams({ libraryName: CONTEXT7_LIBRARY, query: 'dchub' })}`;
    const j = await (await fetch(u, { signal: AbortSignal.timeout(20000) })).json();
    const hit = (j.results || []).find((x) => x.id === CONTEXT7_LIBRARY);
    if (hit) log(`context7: read-back state=${hit.state} lastUpdateDate=${hit.lastUpdateDate}`);
  } catch { /* informational only */ }
  return out === 'failed' ? 1 : 0;
}

function runAgentforge(env, log) {
  // The child gets only what it needs: no npm, registry or Railway tokens.
  const childEnv = { PATH: env.PATH, HOME: env.HOME, AGENTFORGE_API_KEY: env.AGENTFORGE_API_KEY };
  if (env.AGENTFORGE_SERVER_ID) childEnv.AGENTFORGE_SERVER_ID = env.AGENTFORGE_SERVER_ID;
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/agentforge-sync.mjs')], { env: childEnv, stdio: 'inherit', timeout: 8 * 60 * 1000 });
  log(`agentforge: agentforge-sync exited ${r.status}`);
  return r.status === 0 ? 0 : 1;
}

function runListPrs(_env, log, version) {
  const dirs = JSON.parse(fs.readFileSync(path.join(ROOT, 'canonical/directories.json'), 'utf8'));
  const rows = versionCarryingRows(dirs);
  if (!rows.length) { log('list-prs: 0 rows carry a version (expected today); nothing to do'); return 0; }
  for (const r of rows) log(`list-prs: dry run: ${r.id} carries a version; entry ${r.entry_repo || '?'}:${r.entry_file || '?'} should read ${version}. PR mode is not built.`);
  return 0;
}

export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const version = repoVersion();
  const want = argv.length ? argv : TARGETS;
  log(`listing-sync: version ${version}; targets ${want.join(', ')}`);
  let failed = 0;
  for (const t of want) {
    const why = gate(t, env);
    if (why) { log(`${t}: skipped: ${why}`); continue; }
    if (t === 'context7') failed += await runContext7(env, log);
    else if (t === 'agentforge') failed += runAgentforge(env, log);
    else if (t === 'list-prs') failed += runListPrs(env, log, version);
  }
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().then((code) => process.exit(code));
}
