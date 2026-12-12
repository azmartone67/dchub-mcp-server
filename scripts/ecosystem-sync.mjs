#!/usr/bin/env node
// =============================================================================
// ecosystem-sync — tell every listing what DC Hub can do, inside one cycle.
// -----------------------------------------------------------------------------
// WHY THIS EXISTS (2026-09-13). Measured from the outside the night it was
// written, against a live server answering 90 tools / 21,800+ facilities:
//
//   /.well-known/mcp.json ........ 90 · 21,800+    (zone worker, 1h self-sync)
//   official MCP registry ........ 2.12.12 · toolCount 90
//   Smithery ..................... 90 · 21,800+    (local LaunchAgent, daily)
//   Glama server listing ......... 88 · 21,600+ -> 90 at 00:36Z, ~27h after
//                                  the registry carried 90
//   LobeHub ...................... validates 2.12.9 · 88 tools · 20,900+
//   MCP Hive ..................... "88 tools" · "21,200+ verified facilities"
//   mcp.so (two listings) ........ 79 tools · 12,650+ · "$299/mo Pro"
//   /.well-known/agent-card.json . 21,500+ — a pinned floor frozen at import
//
// Nothing that republishes ran more often than daily. The last lane that ran
// often was the rank-defense reflex, ~20 Smithery publishes a day. #355 capped
// it because it fired whether or not anything had changed, and #383 retired
// the rank chase behind it. This lane restores the cadence without that
// failure: it LOOKS every 30 minutes and ACTS only on measured drift.
//
// ONE SOURCE, three inputs, and never a second copy of any of them:
//   /api/v1/canon/phrases   quantities. Accepted only when decide() says
//                           'heal', the SAME predicate refresh-canon-phrases.mjs
//                           gates the daily heal on. A cold or pinned body is a
//                           second floor, and publishing it is how two floors
//                           end up on one page.
//   /mcp tools/list         the tool count every client actually reads.
//   /api/v1/whats-new       the MCP pack cards the owner published.
// Plus one read that judges nothing: /api/v1/listings/summary, which lets the
// paste line name Capacity Source listings while (and only while) some are live.
//
// WHAT IT DOES
//   observe   every sink from the outside, identity before content
//   plan      which EXISTING lane to dispatch: daily-manifest-sync (repo
//             surfaces behind canon), registry-refresh (official registry
//             behind server.json), smithery-freshness (Smithery behind live).
//             It is not a third publisher. Cooldowns come from the Actions
//             API, and a run that cannot read that API dispatches nothing.
//   escalate  listings a person can edit but no API reaches — LobeHub,
//             MCP Hive, our open PRs on curated GitHub lists — into ONE issue
//             for prospecting.
//   watch     listings with no lever at all — PulseMCP, the mcpservers.org
//             card, the Glama server listing, the deprecated Glama duplicate,
//             both mcp.so listings (edit form refuses published listings) —
//             are VERIFIED every full sweep and reported, never escalated.
//             Nobody is asked to email a directory (prospecting brief,
//             2026-09-15).
//
// THREE STATES, never two: in_sync / drift / unreadable. A 403, a timeout, or
// a page that does not carry our identity is UNREADABLE. It is never counted
// as drift and never as clean.
//
//   node scripts/ecosystem-sync.mjs --scope full --out ecosystem-sync
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decide, sourceMarker, marketsAsFloor } from './refresh-canon-phrases.mjs';
import { readFrozen } from './canon-freeze.mjs';
import { PARTIAL_RESULTS_LINE, PARTIAL_RESULTS_HINT } from '../lib/gated-preview.mjs';
import { FLOOR_TOLERANCE, ghWarning, FACILITY_COUNT_WITHDRAWN_REASON, FACILITY_MAP_PROSE, FACILITY_COUNT_PENDING_STATUS } from './canon-floor.mjs';
import { CAPACITY_SUMMARY_PATH, capacityPasteClause, capacityPointersEnabled, capacitySummaryFromHttp, isCapacityLive }
  from '../lib/capacity-source-summary.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = (process.env.DCHUB_ORIGIN || 'https://dchub.cloud').replace(/\/+$/, '');
const REPO = process.env.GITHUB_REPOSITORY || 'azmartone67/dchub-mcp-server';
const PR_AUTHOR = process.env.ECOSYSTEM_PR_AUTHOR || 'azmartone67';
// Our source lives on GitLab (2026-12-01); the GitHub copy is frozen at 2.12.67 and the
// account may close, so our own README and project description are read from GitLab.
// REPO above stays for the GitHub-only reads (workflow runs, our listing PRs).
export const GITLAB_PROJECT = 'azmartone671/dchub-mcp-server';
export const README_URL = `https://gitlab.com/${GITLAB_PROJECT}/-/raw/main/README.md`;
export const PROJECT_API_URL = `https://gitlab.com/api/v4/projects/${encodeURIComponent(GITLAB_PROJECT)}`;

// Our own probe. `dchub` and `probe` both satisfy server.mjs _INTERNAL_SELF_TAG,
// and the tag rides x-mcp-platform on EVERY request, not only on initialize: a
// clientInfo-only tag is lost on any replica that never saw the handshake, and
// the call is then published as external demand (r-ci-selftag, 2026-08-18).
export const SELF_TAG = 'dchub-ecosystem-sync-probe';
const SELF_UA = `${SELF_TAG}/1.0 (+https://gitlab.com/${GITLAB_PROJECT})`;
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/126 Safari/537.36';

export const ISSUE_TITLE = 'Ecosystem sync: listings behind what DC Hub serves';
export const WORKFLOWS = {
  heal: 'daily-manifest-sync.yml',
  registry: 'registry-refresh.yml',
  smithery: 'smithery-freshness.yml',
};
// ★2026-10-27. Smithery's API, CLI and keys stop on 2026-10-31 (smithery.ai/future).
// Its registry read would only ever answer "unreadable" from that day, and the
// issue would list it under "Could not read this sweep" on every full sweep for
// a service that no longer exists. A retired sink is not read at all. The
// smithery-freshness lane has its own dated shutdown gate for the publish side.
export const SINK_RETIRED_FROM = Object.freeze({ smithery: '2026-10-31' });
export function sinkRetired(key, now = Date.now()) {
  const from = SINK_RETIRED_FROM[key];
  return !!from && new Date(now).toISOString().slice(0, 10) >= from;
}

export const COOLDOWN_MIN = { heal: 45, registry: 45, smithery: 120 };
// A lane that just FAILED is not retried every cycle. Its log names the fix.
export const FAILURE_BACKOFF_H = { heal: 6, registry: 6, smithery: 24 };
// Pull listings re-crawl on their own clock. Glama took ~27h on 2026-09-12.
export const PULL_GRACE_H = Number(process.env.ECOSYSTEM_PULL_GRACE_HOURS || 36);
// A "N tools" claim is a stale TOTAL only near the live count. Pack sizes
// (2..18) and other servers' counts on an aggregator page are not claims about
// the whole catalogue, and flagging them would make this lane cry wolf daily.
export const STALE_TOTAL_BELOW = 30;
export const STALE_TOTAL_ABOVE = 10;
// A facility FLOOR ("24,500+") on a surface someone else hosts is still TRUE
// when canon has since risen past it. 2026-09-25 canon went 24,500+ -> 24,600+
// and seven listings refreshed the day before went "stuck" again. Chasing each
// +100 is a weekly public re-edit of third-party PRs that re-notifies their
// maintainers. Within this fraction of canon (and never above it) a hosted
// floor is reported as a conservative floor, not drift. Our own surfaces and
// the ones we publish to are generated from canon, so they stay exact.
// ★2026-09-26 the arithmetic is the shared CANON FLOOR RULE (scripts/canon-floor.mjs,
// owner decision, same as dchub-desktop-extension#5): FLOOR_TOLERANCE is now the
// 0.05 *fraction below canon* (it was the 0.95 multiplier), overclaim is drift,
// more than 5% below is drift, inside 5% is in_sync with a note + ::warning::.
// `ours`/`push` stay exact ON PURPOSE: here a verdict is a HEAL TRIGGER, not a
// pass/fail gate, and those surfaces are regenerated from canon by the lanes
// this script dispatches. Exact there is the analogue of sync-tools-manifest's
// --fix still healing a floor that its CHECK passes.
//
// ★2026-09-27 SUPERSEDED for facilities: the facility COUNT is withdrawn (owner
// decision) until a corroborated "r3" count lands. A listing that shows NO
// facility number is in_sync on facilities; one that still shows ANY facility
// floor — conservative, equal to canon or not — is drift, reason
// "count withdrawn — owner decision 2026-09-27". The tolerance above no longer
// applies to facilities; FLOOR_TOLERANCE stays exported for the shared rule.
export { FLOOR_TOLERANCE };
const CONFIRM_DELAY_MS = Number(process.env.ECOSYSTEM_CONFIRM_DELAY_MS || 40000);

// kind: push   — an API we drive; the dispatched lane fixes it
//       pull   — re-crawls us on its own clock; stuck only past PULL_GRACE_H
//       manual — nothing re-crawls it; a person has to edit it
//       watch  — verify-only: no API, no self-serve edit, no re-scrape that
//                works. Reported every full sweep and NEVER stuck, so it never
//                asks a person for anything. Its fix text says what was measured
//       ours   — a DC Hub surface; fixed in a repo or the worker, never by
//                prospecting
export const SINKS = {
  official: { label: 'Official MCP registry', kind: 'push', scope: 'core',
    fix: 'registry-refresh.yml publishes server.json; dispatched automatically when the registry is behind' },
  smithery: { label: 'Smithery', kind: 'push', scope: 'core',
    fix: 'smithery-freshness.yml republishes the live catalogue; dispatched automatically on drift. The description write needs a SMITHERY_API_KEY with servers:write' },
  mcp_json: { label: '/.well-known/mcp.json', kind: 'ours', scope: 'core', path: '/.well-known/mcp.json',
    fix: 'tools[] self-syncs from live tools/list within 1h; the top-level card is the Cloudflare zone worker (owner paste)' },
  server_card: { label: 'MCP server card', kind: 'ours', scope: 'core', path: '/.well-known/mcp/server-card.json',
    fix: 'dchub-backend ai_discovery_routes (canon_text)' },
  llms_txt: { label: '/llms.txt', kind: 'ours', scope: 'core', path: '/llms.txt',
    fix: 'dchub-frontend canon heal' },
  agents_md: { label: '/AGENTS.md', kind: 'ours', scope: 'core', path: '/AGENTS.md',
    fix: 'dchub-backend routes/agents_md_fallback.py' },
  agent_card: { label: '/.well-known/agent-card.json', kind: 'ours', scope: 'core', path: '/.well-known/agent-card.json',
    fix: 'dchub-backend routes/agent_a2a.py' },
  openapi: { label: '/openapi.json', kind: 'ours', scope: 'core', path: '/openapi.json',
    fix: 'dchub-backend ai_discovery_routes (canon_text)' },
  connect: { label: '/connect', kind: 'ours', scope: 'core', path: '/connect',
    fix: 'dchub-backend connect template (canon placeholders)' },
  integrations: { label: '/integrations', kind: 'ours', scope: 'core', path: '/integrations',
    fix: 'dchub-backend integrations landing' },
  mcp_standing: { label: '/mcp-standing', kind: 'ours', scope: 'core', path: '/mcp-standing',
    fix: 'dchub-backend routes/mcp_standing.py' },
  readme: { label: 'GitLab README (main)', kind: 'ours', scope: 'core',
    fix: 'daily-manifest-sync heals README.md; dispatched automatically when canon moves' },
  gh_description: { label: 'GitLab project description', kind: 'ours', scope: 'core',
    fix: 'edit the description in the GitLab project settings' },
  glama_connector: { label: 'Glama connector', kind: 'pull', scope: 'full',
    url: 'https://glama.ai/mcp/connectors/cloud.dchub/mcp-server',
    fix: 'mirrors the official registry and re-tests the live server on Glama\'s own clock' },
  glama_server: { label: 'Glama server listing', kind: 'watch', scope: 'full',
    url: 'https://glama.ai/mcp/servers/azmartone67/dchub-mcp-server',
    schema: 'https://glama.ai/mcp/servers/azmartone67/dchub-mcp-server/schema',
    fix: 'verify-only. Glama re-syncs the repo and rebuilds on its own clock (a new count took ~27h to appear on 2026-09-12), and no API can trigger it' },
  pulsemcp: { label: 'PulseMCP', kind: 'watch', scope: 'full',
    url: 'https://www.pulsemcp.com/servers/dchub',
    fix: 'verify-only. PulseMCP writes this blurb itself, and the listing has no claim or edit control' },
  mcpservers_org: { label: 'mcpservers.org card', kind: 'watch', scope: 'full',
    url: 'https://mcpservers.org/servers/azmartone67/dchub-mcp-server', slug: 'azmartone67/dchub-mcp-server',
    fix: 'verify-only. The card is the description mcpservers.org stored when the listing was made: the record has never been updated, and its Request update control changed nothing after 2026-07-27. The page body below it is our README' },
  glama_duplicate: { label: 'Glama duplicate connector', kind: 'watch', scope: 'full',
    url: 'https://glama.ai/mcp/connectors/cloud.dchub/dc-hub-data-center-intelligence-mcp-server',
    fix: 'verify-only. A Glama-native copy of cloud.dchub/mcp-server, deprecated 2026-09-05 (Glama offers no deletion). Its frozen AI review still quotes a retired tool count. In sync means it is still deprecated' },
  lobehub: { label: 'LobeHub', kind: 'manual', scope: 'full',
    url: 'https://market.lobehub.com/api/v1/plugins/azmartone67-dchub-mcp-server',
    page: 'https://market.lobehub.com/s/plugins/azmartone67-dchub-mcp-server',
    fix: 'claimed listing that still validates an old version. Owner republishes it on LobeHub Market' },
  mcphive: { label: 'MCP Hive', kind: 'manual', scope: 'full',
    url: 'https://mcp-hive.com/explore?provider=0f32e358-d410-4e19-9e77-e6dd91150386',
    fix: 'provider-authored description. Edit it in the mcp-hive.com provider dashboard' },
  mcp_hunter: { label: 'MCP Hunter', kind: 'watch', scope: 'full',
    url: 'https://mcp-hunter.com/server/dc-hub', md: 'https://mcp-hunter.com/server/dc-hub.md',
    fix: 'verify-only. It shows the tools/list it measured once at submission (2026-10-20), and the maker account has no re-check control; the owner asked MCP Hunter for a re-measure on 2026-10-25' },
  mcp_so: { label: 'mcp.so', kind: 'watch', scope: 'full',
    url: 'https://mcp.so/servers/dchub-mcp-server',
    fix: 'verify-only. mcp.so\'s edit form refuses published listings (owner, 2026-09-24), its GitHub repo has been unmaintained since 2025-03, and mcp.so support was asked to fix it on 2026-09-25' },
  mcp_so_secondary: { label: 'mcp.so (second listing)', kind: 'watch', scope: 'full',
    url: 'https://mcp.so/servers/dchub-backend',
    fix: 'verify-only. Same form. mcp.so support was asked on 2026-09-25 to merge it into the primary listing' },
};

/** The sinks one sweep reads: the scope's sinks, minus any that have been retired. */
export function sinksToRead(keys, scope, now = Date.now()) {
  return keys.filter((k) => (scope === 'full' || SINKS[k].scope === 'core') && !sinkRetired(k, now));
}


const IDENTITY_RE = /dc ?hub|dchub/i;

// ── pure helpers (exported for test/ecosystem-sync.test.mjs) ───────────────

const ENTITY = { '&amp;': '&', '&#x27;': "'", '&#39;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' };

/** What a reader sees: no scripts, no styles, no tags, entities decoded. */
export function visibleText(html) {
  return String(html || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:amp|#x27|#39|quot|lt|gt|nbsp);/g, (m) => ENTITY[m])
    .replace(/\s+/g, ' ')
    .trim();
}

/** Glama prints each release's PREVIOUS tool text beside the new one
 *  ("Previous value: ...88 tools... New value: ...90 tools..."). The old half is
 *  history, not a claim the listing makes today. */
export function stripChangelogDiffs(text) {
  return String(text || '').replace(/Previous value:[\s\S]*?New value:/g, ' ');
}

const decodeEntities = (s) => String(s || '').replace(/&(?:amp|#x27|#39|quot|lt|gt|nbsp);/g, (m) => ENTITY[m]);
const CARD_META_RE = /^(?:description|og:description|twitter:description|og:title|twitter:title)$/i;

/** The listing CARD a page publishes in its <head>: the meta / og / twitter
 *  description and title. A link preview, a search result and an AI crawler
 *  read these, and visibleText() never sees them — it deletes every tag, and a
 *  meta's text lives in an attribute. QA 2026-09-25 read "92 tools across
 *  22,900+ facilities" in Glama's meta/og/JSON-LD while the sweep, reading only
 *  the body, reported the body's 22,100+. */
export function metaCardText(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = tag.match(/\b(?:name|property)\s*=\s*"([^"]*)"/i)?.[1];
    const content = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1];
    if (key && content != null && CARD_META_RE.test(key)) out.push(decodeEntities(content));
  }
  return out.join('\n');
}

// JSON-LD node types that describe THIS listing. Organization / BreadcrumbList
// are the host's own and carry nothing about us; an ItemList of related servers
// would carry other servers' counts, so it is not read either.
const LD_TYPES = new Set(['SoftwareApplication', 'WebApplication', 'Product', 'FAQPage']);

/** Every string inside the page's JSON-LD nodes about this listing. Like the
 *  meta card, it sits in a <script> that visibleText() drops wholesale. */
export function jsonLdText(html) {
  const out = [];
  const walk = (v) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const m of String(html || '').matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let doc;
    try { doc = JSON.parse(m[1]); } catch { continue; }
    const nodes = Array.isArray(doc?.['@graph']) ? doc['@graph'] : (Array.isArray(doc) ? doc : [doc]);
    for (const n of nodes) {
      const types = [].concat(n?.['@type'] || []);
      if (types.some((t) => LD_TYPES.has(t))) walk(n);
    }
  }
  return out.join('\n');
}

/** What a hosted page states about us in its <head>: meta card + JSON-LD. */
export function headText(html) {
  return `${metaCardText(html)}\n${jsonLdText(html)}`.trim();
}

const FLOOR_RE = /\b(\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d)?\s?[kK])\+\s+(?:(?:distinct|discovered|verified|tracked|mapped|global)\s+)?(?:data[- ]cent(?:er|re)\s+)?(?:facilit(?:y|ies)|data[- ]cent(?:er|re)s)\b/g;

/** "21,800+" -> 21800 · "20K+" -> 20000 · anything else -> null */
export function parseFloor(phrase) {
  const s = String(phrase ?? '').trim().replace(/\+$/, '');
  const k = s.match(/^(\d{1,3}(?:\.\d)?)\s?[kK]$/);
  if (k) return Math.round(Number(k[1]) * 1000);
  if (/^\d{1,3}(?:,\d{3})+$/.test(s) || /^\d+$/.test(s)) return Number(s.replace(/,/g, ''));
  return null;
}

// A floor the page quotes from someone else's listing ("its description still
// read \u201c20K+ facilities\u201d") is not a claim the page makes. /mcp-standing
// prints it on purpose (backend routes/mcp_standing.py `_NO_VERIFIED_MARK`).
// Only the "still read <curly-quoted>" form is exempt; a bare floor is still read.
const QUOTED_LISTING_RE = /\bstill\s+read\s+\u201c[^\u201d]*\u201d/gi;

/** Every facility floor a text states, as written ("21,800+", "20K+"). */
export function facilityFloors(text) {
  const out = new Set();
  const own = String(text || '').replace(QUOTED_LISTING_RE, ' ');
  for (const m of own.matchAll(FLOOR_RE)) out.add(`${m[1].replace(/\s/g, '')}+`);
  return [...out];
}

const TOOL_CLAIM_RE = /\b(\d{2,3})\s+(?:live\s+)?(?:read-only\s+)?(?:MCP\s+)?tools\b/gi;

// A figure the page attributes to someone else's copy of us ("mcp.so lists 79
// tools (their copy; we serve 92)") is not a claim the page makes. /mcp-standing
// prints it on purpose (backend routes/mcp_standing.py `_tools_cell`), so it must
// not be read as our own stale total. Only the "(their copy" form is exempt.
const THEIR_COPY_RE = /\b[\w.-]+\s+lists\s+\d{2,3}\s+tools\s*\(their copy[^)]*\)/gi;

/** Every "N tools" a text states, as numbers. */
export function toolClaims(text) {
  const out = new Set();
  const own = String(text || '').replace(THEIR_COPY_RE, ' ');
  for (const m of own.matchAll(TOOL_CLAIM_RE)) out.add(Number(m[1]));
  return [...out].sort((a, b) => a - b);
}

/** A stale whole-catalogue count: near the live one but not it. */
export function isStaleTotal(n, live) {
  return Number.isInteger(n) && Number.isInteger(live) && n !== live
    && n >= live - STALE_TOTAL_BELOW && n <= live + STALE_TOTAL_ABOVE;
}

const BANNED_RE = /\$\s?(?:299|199)(?:\.00)?(?![\d,])|\bFounding\b/g;

/** Pricing copy that must not appear anywhere: Pro is $99 only, no Founding. */
export function bannedClaims(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(BANNED_RE)) out.add(m[0].replace(/\s/g, ''));
  return [...out];
}

// ── tool description drift (2026-10-25) ────────────────────────────────────
// A listing can serve the right 94 tool NAMES with last week's descriptions:
// mcp#1150 reworded analyze_parcel / find_sites and Smithery, LobeHub, MCP
// Hive and MCP Hunter kept "Loudoun County VA first" for days, because every
// check here compared names, counts, floors and banned copy only (Grok
// #117021). These compare each tool's text on a listing with live tools/list.

/** One description, rendered or escaped any way a listing stores it, reduced
 *  to its words: JS/JSON escapes, entities, tags, smart quotes and markdown
 *  (code, bold, _emphasis_) removed, whitespace collapsed to single spaces. */
export function normToolText(s) {
  let t = String(s || '');
  // A payload escaped twice (an RSC string holding JSON) needs two passes.
  for (let i = 0; i < 3; i++) {
    const u = t.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\(["'\\/])/g, '$1').replace(/\\[nrt]/g, ' ');
    if (u === t) break;
    t = u;
  }
  return t
    .replace(/&(?:amp|#x27|#39|quot|lt|gt|nbsp);/g, (m) => ENTITY[m])
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/<[^>]*>/g, ' ')
    .replace(/<[^>]*$/, '')              // a copy cut inside a tag (an autolinked URL's href)
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[`*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sentences of a normalized description, each with its spaces removed so a
 *  listing's line wrapping or tag spacing cannot make two copies differ. */
export function toolSentences(norm) {
  return String(norm || '').split(/(?<=[.!?])\s+(?=["(A-Z])/).map((x) => x.replace(/\s+/g, '')).filter(Boolean);
}

// Sentences server.mjs adds to a description only under a flag
// (gatedPreviewOn): a listing built with the other setting shows them or not.
const OPTIONAL_TOOL_SENTENCES = [PARTIAL_RESULTS_LINE, PARTIAL_RESULTS_HINT];
const TOOL_TEXT_MIN = 40;        // a copy shorter than this proves nothing
const ELLIPSIS_RE = /(?:…|\.\.\.|\[shortened\])$/i;   // MCP Hunter writes [shortened]

/** in_sync when every sentence of the listing's copy is one we publish for the
 *  tool (`ours`: live text plus any variant: the manifest, a flag sentence), the
 *  last one allowed to stop early (cards truncate). A sentence we no longer
 *  publish anywhere is stale. Order and omissions are not judged: a listing
 *  that leaves a sentence out says nothing false. 'unknown' when too short. */
export function toolTextVerdict(ours, copy) {
  const refs = (Array.isArray(ours) ? ours : [ours]).concat(OPTIONAL_TOOL_SENTENCES);
  const known = new Set(refs.flatMap((r) => toolSentences(normToolText(r))));
  const c = normToolText(copy).replace(ELLIPSIS_RE, '').trim();
  if (c.replace(/\s+/g, '').length < TOOL_TEXT_MIN) return 'unknown';
  const sents = toolSentences(c);
  for (let i = 0; i < sents.length; i++) {
    const x = sents[i];
    if (known.has(x)) continue;
    if (i === sents.length - 1 && [...known].some((k) => k.startsWith(x))) continue;
    return 'stale';
  }
  return 'in_sync';
}

/** A raw-text anchor for one live description: its opening, cut before the
 *  first character a listing might encode differently, and unique among the
 *  live tools. null when no safe anchor exists. */
export function toolTextAnchor(desc, allDescs) {
  const m = /^[A-Za-z0-9 ,.;:()-]+/.exec(String(desc || ''));
  if (!m || m[0].length < 30) return null;
  const a = m[0].slice(0, 120);
  return allDescs.filter((d) => String(d || '').startsWith(a)).length === 1 ? a : null;
}

// Where a listing's copy of one description ends: the quote closing a JSON
// string or attribute (escaped once inside an RSC payload: \" ends, \\\" is a
// quote in the text), a block closer, or the next markdown list item.
const SEGMENT_END_RE = /(?<!\\)\\?"|<\/(?:p|td|th|div|li|dd|section|article)>|\n\s*- |\n\n/;

/** Every copy of `desc` in a page's raw text (HTML, an RSC payload or markdown). */
export function toolTextCopies(raw, anchor, desc) {
  const out = [];
  if (!anchor) return out;
  const text = String(raw || '');
  const cap = String(desc || '').length * 2 + 400;
  for (let i = text.indexOf(anchor); i !== -1 && out.length < 6; i = text.indexOf(anchor, i + anchor.length)) {
    const rest = text.slice(i, i + cap);
    const end = SEGMENT_END_RE.exec(rest.slice(anchor.length));
    out.push(end ? rest.slice(0, anchor.length + end.index) : rest);
  }
  return out;
}

/** Tools whose description on a listing differs from live tools/list.
 *  `live` is [{name, description, alts?}]: `alts` are other texts we publish for
 *  that tool (mcp-server.json, which repo-built listings such as Glama read,
 *  can carry a flag variant live does not serve), and a copy matching any of
 *  them is ours. `sink` is { map: {name: description} } for
 *  a listing that stores tools as records, or { text } for a page. A tool is
 *  stale only when every copy found is stale, so a changelog printing the old
 *  text beside the new one stays in sync. Tools not found are not judged. */
export function staleToolTexts(live, sink) {
  if (!Array.isArray(live) || !live.length || !sink) return [];
  const descs = live.map((t) => String(t?.description || ''));
  const stale = [];
  for (const t of live) {
    const desc = String(t?.description || '');
    let copies;
    if (sink.map) {
      copies = Object.prototype.hasOwnProperty.call(sink.map, t.name) ? [sink.map[t.name]] : [];
    } else {
      copies = toolTextCopies(sink.text, toolTextAnchor(desc, descs), desc);
    }
    const ours = [desc, ...(Array.isArray(t.alts) ? t.alts : [])];
    const verdicts = copies.map((c) => toolTextVerdict(ours, c)).filter((v) => v !== 'unknown');
    if (verdicts.length && verdicts.every((v) => v === 'stale')) stale.push(t.name);
  }
  return stale;
}

/** Live tool texts with mcp-server.json's text attached as an alt where it
 *  differs (anchors still come from live). */
export function withManifestTexts(texts, manifest) {
  const m = toolRecordMap(manifest?.tools);
  return texts.map((t) => (m[t.name] && m[t.name] !== t.description ? { ...t, alts: [m[t.name]] } : t));
}

/** The drift line for stale tool text, or '' when none. */
export function staleToolReason(names) {
  if (!names?.length) return '';
  const head = names.slice(0, 6).join(', ');
  return `stale tool description${names.length > 1 ? 's' : ''}: ${head}${names.length > 6 ? ` (+${names.length - 6} more)` : ''}`;
}

/** Records shaped [{name, description}] (Smithery, LobeHub) as a sink map. */
export function toolRecordMap(tools) {
  const map = {};
  for (const t of Array.isArray(tools) ? tools : []) {
    if (t && typeof t.name === 'string' && typeof t.description === 'string') map[t.name] = t.description;
  }
  return map;
}

export function semverCmp(a, b) {
  const p = (v) => String(v || '').split(/[.+-]/).slice(0, 3).map((x) => Number.parseInt(x, 10) || 0);
  const A = p(a);
  const B = p(b);
  for (let i = 0; i < 3; i += 1) if (A[i] !== B[i]) return A[i] < B[i] ? -1 : 1;
  return 0;
}

/** Our isLatest entry, plus any OTHER name in our namespace that is still
 *  isLatest. The search returns every historical version, and the first N rows
 *  are the OLDEST — never slice them (2026-07-27 retraction). */
export function pickOfficial(body, name) {
  const OFFICIAL = 'io.modelcontextprotocol.registry/official';
  const PUB = 'io.modelcontextprotocol.registry/publisher-provided';
  const ns = String(name || '').split('/')[0];
  const latest = (Array.isArray(body?.servers) ? body.servers : [])
    .filter((s) => s?._meta?.[OFFICIAL]?.isLatest === true && typeof s?.server?.name === 'string');
  const ours = latest.find((s) => s.server.name === name) || null;
  const others = latest
    .filter((s) => s.server.name !== name && s.server.name.startsWith(`${ns}/`))
    .map((s) => ({ name: s.server.name, version: s.server.version, status: s._meta[OFFICIAL].status || null }));
  if (!ours) return { found: false, others };
  const meta = ours._meta[OFFICIAL];
  const pp = ours.server._meta?.[PUB] || {};
  return {
    found: true,
    version: ours.server.version || null,
    status: meta.status || null,
    publishedAt: meta.publishedAt || null,
    toolCount: Number.isInteger(pp.toolCount) ? pp.toolCount : null,
    description: String(ours.server.description || ''),
    others,
  };
}

/** The "Available Tools" badge Glama renders from its own introspection. Its
 *  React markup splits the text ("90<!-- --> tool<!-- -->s"), and the page also
 *  carries an AI review ("With 82 tools...") and changelog diffs, so a loose
 *  "N tools" scan reads three different numbers off a page whose answer is one. */
export function glamaBadge(html) {
  const s = String(html || '');
  const i = s.indexOf('Available Tools</h2>');
  if (i < 0) return null;
  const m = s.slice(i, i + 800).match(/>\s*(\d{1,3})(?:<!-- -->)?\s*tool(?:<!-- -->)?s?\s*</);
  return m ? Number(m[1]) : null;
}

/** Newest Glama release on the page. INFORMATIONAL ONLY: Glama numbers its
 *  releases on its own counter, so it is never compared to server.json. */
export function glamaLatestRelease(html) {
  const rel = [...String(html || '').matchAll(/v(?:<!-- -->)?(\d+\.\d+\.\d+)<\/code><\/span><time[^>]*dateTime="([^"]+)"/g)]
    .map((m) => ({ version: m[1], at: m[2] }));
  rel.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return rel[0] || null;
}

/** MCP Hive's provider page lists servers as schema.org ItemList JSON-LD. Our
 *  record is the item that names us; other providers' counts are not ours. */
export function hiveItem(html) {
  for (const m of String(html || '').matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    let doc;
    try { doc = JSON.parse(m[1]); } catch { continue; }
    const items = Array.isArray(doc?.itemListElement) ? doc.itemListElement : [];
    for (const it of items) {
      const x = it?.item || it;
      const txt = `${x?.name || ''} ${x?.description || ''}`;
      if (IDENTITY_RE.test(txt)) return { name: String(x?.name || ''), description: String(x?.description || '') };
    }
  }
  return null;
}

/** mcpservers.org server-renders a page's records into one seroval payload: a
 *  sponsor before ours and related servers after it, each with its own
 *  description. Ours is the record carrying our slug, and it ends where the next
 *  record's slug begins. Its `description` is the card (meta description,
 *  search result, link preview), a copy stored when the listing was made; the
 *  README rendered below it is a separate, re-scraped document. */
export function mcpserversRecord(html, slug) {
  const s = String(html || '');
  const at = s.indexOf(`slug:${JSON.stringify(slug)}`);
  if (at < 0) return null;
  const next = s.indexOf('slug:"', at + 1);
  const rec = s.slice(at, next < 0 ? at + 4000 : next);
  const str = (key) => {
    const m = rec.match(new RegExp(`[,{]${key}:"((?:[^"\\\\]|\\\\.)*)"`));
    if (!m) return null;
    try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
  };
  const date = (key) => rec.match(new RegExp(`[,{]${key}:\\$R\\[\\d+\\]=new Date\\("([^"]+)"\\)`))?.[1] || null;
  const description = str('description');
  if (description == null) return null;
  return { name: str('name'), description, updatedAt: date('updatedAt'), repoPushedAt: date('repoPushedAt') };
}

/** What the mcpservers.org card claims. The record describes one server, so a
 *  tool count in it is a claim about the whole catalogue, whatever its size. */
export function observeMcpServers(html, ssot, slug) {
  const rec = mcpserversRecord(html, slug);
  if (!rec) return { read: false, error: 'our record is not on the page (bot wall, or the listing is gone)' };
  const live = Number.isInteger(ssot?.tools) ? ssot.tools : null;
  return {
    read: true,
    floors: facilityFloors(rec.description),
    banned: bannedClaims(rec.description),
    extra: live == null ? [] : toolClaims(rec.description).filter((n) => n !== live).map((n) => `card says ${n} tools (live ${live})`),
    info: `record ${rec.updatedAt ? `updated ${rec.updatedAt}` : 'never updated'}; repo last seen ${rec.repoPushedAt || 'unknown'}`,
  };
}

/** A deprecated Glama connector renders a banner, and its page payload carries
 *  deprecatedAt with a timestamp. A live connector's payload names the key with
 *  no value after it. Neither marker means the page cannot be judged. */
export function glamaDeprecation(html) {
  const s = String(html || '');
  if (/has been deprecated\s*<\/strong>/i.test(s)) {
    const at = s.match(/deprecatedAt\\*",\\*"(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)/);
    return { deprecated: true, at: at ? at[1] : null };
  }
  if (/deprecatedAt\\*",\\*"deprecationComment/.test(s)) return { deprecated: false, at: null };
  return null;
}

/** The duplicate's verdict is its deprecation plus its CARD. The frozen AI
 *  review in the body is Glama's own copy, and no commit or admin edit reaches
 *  it, so the body is never judged. The card is different: the <head> meta /
 *  og / JSON-LD is what a link preview, a search result and a crawler quote,
 *  deprecated or not, so a stale floor or a banned price there is reported
 *  (QA 2026-09-25 reported the duplicate showing the server page's card while
 *  this lane marked it in sync: only the deprecation banner was read). */
export function observeGlamaDuplicate(html) {
  if (!/cloud\.dchub/.test(String(html || ''))) return { read: false, error: 'no DC Hub identity on the page' };
  const d = glamaDeprecation(html);
  if (!d) return { read: false, error: 'deprecation state is not on the page' };
  const card = headText(html);
  const said = { floors: facilityFloors(card), toolClaims: toolClaims(metaCardText(html)), banned: bannedClaims(card) };
  return d.deprecated
    ? { read: true, ...said, info: `deprecated${d.at ? ` since ${d.at}` : ''}` }
    : { read: true, ...said, extra: ['the duplicate is live again: it is no longer deprecated'] };
}

/** Pack names from the What's New MCP pack cards ("/mcp/grid" -> "grid"). */
export function packCodes(body) {
  const cards = Array.isArray(body?.platform) ? body.platform : [];
  return [...new Set(cards
    .filter((c) => /mcp pack/i.test(String(c?.tag || '')) && /^\/mcp\/[a-z0-9-]+$/.test(String(c?.code || '')))
    .map((c) => c.code.slice('/mcp/'.length)))].sort();
}

/** The canon body, only if the daily heal would accept it. */
export function usableCanon(body) {
  const verdict = decide(body);
  if (verdict !== 'heal') return { canon: null, verdict, marker: sourceMarker(body?.source) };
  const tools = Number(body.tools);
  // facilities may be numeric (kept by the backend) or, once the backend says
  // so, carry facilities_count_status "corroboration_pending" instead; neither is
  // published by this lane any more, so neither is required.
  const facilitiesOk = parseFloor(body.facilities) != null
    || body.facilities_count_status === FACILITY_COUNT_PENDING_STATUS;
  if (!Number.isInteger(tools) || !facilitiesOk) {
    return { canon: null, verdict: 'keep', marker: sourceMarker(body?.source) };
  }
  return {
    canon: {
      tools, facilities: body.facilities, deals: body.deals, markets: marketsAsFloor(body).markets,
      countries: body.countries, substations: body.substations, source: body.source,
    },
    verdict,
    marker: 'live',
  };
}

export const SNAPSHOT_FIELDS = ['tools', 'facilities', 'deals', 'markets', 'countries', 'substations'];

/** What a heal would change: the committed snapshot and server.json vs live.
 *
 * ★2026-09-29 `frozen` (canonical/canon_frozen.json, scripts/canon-freeze.mjs):
 *   a frozen key differs from live ON PURPOSE (frz-canon-facility-floor), and a
 *   heal would not change it, so it is not drift. Counting it would dispatch
 *   daily-manifest-sync every run for a difference nothing may close. */
export function repoDrift({ snapshot, canon, serverJson, liveTools, frozen = {} }) {
  const out = [];
  if (canon) {
    for (const k of SNAPSHOT_FIELDS) {
      if (Object.hasOwn(frozen || {}, k)) continue;
      if (canon[k] != null && snapshot?.[k] != null && String(snapshot[k]) !== String(canon[k])) {
        out.push(`canon_phrases.json ${k} ${snapshot[k]} -> ${canon[k]}`);
      }
    }
  }
  const tc = serverJson?._meta?.['io.modelcontextprotocol.registry/publisher-provided']?.toolCount;
  if (Number.isInteger(liveTools) && Number.isInteger(tc) && tc !== liveTools) {
    out.push(`server.json toolCount ${tc} -> ${liveTools}`);
  }
  return out;
}

/** in_sync / drift / unreadable for one observation against the single source.
 *  `kind` is the sink's kind. Without it every floor must match exactly. A
 *  conservative floor on a hosted surface is returned in `notes`, never dropped.
 *  (2026-09-27: facility floors no longer produce notes — any one is drift.
 *  `kind` is kept in the signature for callers and future per-kind rules.) */
export function judge(obs, ssot, { kind } = {}) {
  if (!obs || obs.read !== true) return { state: 'unreadable', reasons: [obs?.error || 'not read'] };
  const reasons = [];
  const notes = [];
  const liveTools = Number.isInteger(ssot?.tools) ? ssot.tools : null;
  if (liveTools != null) {
    if (Number.isInteger(obs.tools) && obs.tools !== liveTools) {
      reasons.push(`serves ${obs.tools} tools (live ${liveTools})`);
    }
    const stale = (obs.toolClaims || []).filter((n) => isStaleTotal(n, liveTools));
    if (stale.length) reasons.push(`says ${stale.join('/')} tools (live ${liveTools})`);
  }
  // Judged whatever canon says, and whether or not canon was read: there is no
  // canon value a facility number could match any more.
  const floors = [...new Set(obs.floors || [])];
  if (floors.length) reasons.push(`says ${floors.join(' / ')} facilities — ${FACILITY_COUNT_WITHDRAWN_REASON}`);
  if (obs.version && ssot?.version && semverCmp(obs.version, ssot.version) < 0) {
    reasons.push(`version ${obs.version} (server.json ${ssot.version})`);
  }
  if (obs.banned?.length) reasons.push(`banned pricing copy: ${obs.banned.join(', ')}`);
  const staleText = staleToolReason(obs.staleTools);
  if (staleText) reasons.push(staleText);
  for (const r of obs.extra || []) reasons.push(r);
  const verdict = { state: reasons.length ? 'drift' : 'in_sync', reasons };
  if (notes.length) verdict.notes = notes;
  return verdict;
}

const ageMin = (run, now) => (run?.created_at ? (now - Date.parse(run.created_at)) / 60000 : Infinity);

/** One lane's gate: may we dispatch it right now? Never blind, never twice. */
export function gate(lane, runs, now) {
  if (runs == null) return { ok: false, why: 'cannot read Actions runs, so nothing is dispatched blind' };
  const list = Array.isArray(runs[lane]) ? runs[lane] : [];
  const active = list.find((r) => r.status && r.status !== 'completed');
  if (active) return { ok: false, why: `a ${WORKFLOWS[lane]} run is already ${active.status}` };
  const last = list[0];
  const mins = ageMin(last, now);
  if (last?.conclusion === 'failure' && mins < FAILURE_BACKOFF_H[lane] * 60) {
    return { ok: false, failing: true, why: `last ${WORKFLOWS[lane]} run FAILED ${Math.round(mins)} min ago; its log names the fix (${last.html_url || 'see Actions'})` };
  }
  if (mins < COOLDOWN_MIN[lane]) {
    return { ok: false, why: `${WORKFLOWS[lane]} ran ${Math.round(mins)} min ago (cooldown ${COOLDOWN_MIN[lane]} min)` };
  }
  return { ok: true, why: '' };
}

/** Which existing lanes to dispatch this cycle, and why each one is held. */
export function planActions({ healDrift, registryBehind, smitheryReasons, runs, openHealPrs, now = Date.now() }) {
  const plan = {};
  if (!healDrift?.length) {
    plan.heal = { dispatch: false, why: 'repo snapshot and server.json match the live source' };
  } else if (openHealPrs == null) {
    plan.heal = { dispatch: false, why: 'cannot read open PRs, so no heal is dispatched blind' };
  } else if (openHealPrs.length) {
    plan.heal = { dispatch: false, why: `heal PR #${openHealPrs[0].number} is already open, waiting for it to merge` };
  } else {
    const g = gate('heal', runs, now);
    plan.heal = { dispatch: g.ok, why: g.ok ? healDrift.join('; ') : g.why, failing: !!g.failing };
  }
  if (!registryBehind) {
    plan.registry = { dispatch: false, why: 'official registry is not behind server.json' };
  } else {
    const g = gate('registry', runs, now);
    plan.registry = { dispatch: g.ok, why: g.ok ? registryBehind : g.why, failing: !!g.failing };
  }
  if (!smitheryReasons?.length) {
    plan.smithery = { dispatch: false, why: 'Smithery serves the live catalogue' };
  } else {
    const g = gate('smithery', runs, now);
    plan.smithery = { dispatch: g.ok, why: g.ok ? smitheryReasons.join('; ') : g.why, failing: !!g.failing };
  }
  return plan;
}

/** Listings that need a person: manual ones on any drift, pull ones only once
 *  the re-crawl window has passed. An unknown change time pages: unknown must
 *  not buy silence. */
export function stuckKeys(results, { hoursSinceChange }) {
  return results
    .filter((r) => r.verdict.state === 'drift')
    .filter((r) => r.kind === 'manual'
      || (r.kind === 'pull' && (hoursSinceChange == null || hoursSinceChange >= PULL_GRACE_H)))
    .map((r) => r.key)
    .sort();
}

export function stuckMarker(body) {
  const m = String(body || '').match(/<!-- ecosystem-sync:stuck=([^>]*?) -->/);
  return m ? m[1].split(',').map((s) => s.trim()).filter(Boolean).sort() : null;
}

/** Keys that were not stuck last time. A previous body we could not read
 *  yields nothing, so a blind run never spams a comment. */
export function newlyStuck(previous, current) {
  if (previous == null) return [];
  return current.filter((k) => !previous.includes(k));
}

export function resolveScope(scope, now = new Date()) {
  if (scope === 'core' || scope === 'full') return scope;
  return now.getUTCHours() % 2 === 0 && now.getUTCMinutes() < 30 ? 'full' : 'core';
}

// ── network ────────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const bust = (u) => `${u}${u.includes('?') ? '&' : '?'}_=${Date.now()}`;

// Some listing hosts sit behind a bot wall that refuses Node's TLS client and
// answers the same request from Python's urllib. Measured 2026-09-13 on
// PulseMCP: fetch 403, curl 403, urllib 200 with the page intact. The retry is
// a second READ of the same URL, never a different claim, and a 403 there too
// stays UNREADABLE.
const PY_FETCH = [
  'import sys, json, urllib.request',
  'req = urllib.request.Request(sys.argv[1], headers={"User-Agent": sys.argv[2], "Accept": "text/html,application/json"})',
  'try:',
  '    r = urllib.request.urlopen(req, timeout=30)',
  '    print(json.dumps({"status": r.status, "text": r.read().decode("utf-8", "replace")}))',
  'except urllib.error.HTTPError as e:',
  '    print(json.dumps({"status": e.code, "text": ""}))',
].join('\n');

function pyFetch(url, ua) {
  return new Promise((resolve) => {
    execFile('python3', ['-c', PY_FETCH, url, ua], { timeout: 45000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) {
        resolve({ ok: false, status: 0, text: '', error: `python read failed: ${String(err.message || err).slice(0, 120)}` });
        return;
      }
      try {
        const j = JSON.parse(stdout);
        resolve({ ok: j.status >= 200 && j.status < 300, status: j.status, text: j.text || '' });
      } catch {
        resolve({ ok: false, status: 0, text: '', error: 'python read returned no JSON' });
      }
    });
  });
}

async function fetchText(url, { ua = BROWSER_UA, accept = 'text/html,application/json;q=0.9,*/*;q=0.8', timeoutMs = 30000, headers = {} } = {}) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': ua, Accept: accept, ...headers },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const res = { ok: r.ok, status: r.status, text: await r.text() };
    if (res.status === 403 && !new URL(url).hostname.endsWith('dchub.cloud')) {
      const py = await pyFetch(url, ua);
      if (py.ok) return py;
    }
    return res;
  } catch (e) {
    return { ok: false, status: 0, text: '', error: String(e?.message || e) };
  }
}

function lastJsonFrame(text) {
  const t = String(text || '').trim();
  if (t.startsWith('{')) { try { return JSON.parse(t); } catch { return null; } }
  let last = null;
  for (let ln of t.split('\n')) {
    ln = ln.trim();
    if (ln.startsWith('data:')) ln = ln.slice(5).trim();
    if (ln.startsWith('{')) { try { last = JSON.parse(ln); } catch { /* not a frame */ } }
  }
  return last;
}

async function mcpToolList(url) {
  const hdrs = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    'user-agent': SELF_UA,
    'x-mcp-platform': SELF_TAG,
  };
  try {
    const init = await fetch(url, {
      method: 'POST', headers: hdrs, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize',
        params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: SELF_TAG, version: '1' } } }),
    });
    const initBody = lastJsonFrame(await init.text());
    const sid = init.headers.get('mcp-session-id');
    const h2 = sid ? { ...hdrs, 'mcp-session-id': sid } : hdrs;
    await fetch(url, { method: 'POST', headers: h2, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })
      .then((r) => r.text()).catch(() => {});
    const tl = await fetch(url, { method: 'POST', headers: h2, signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
    const body = lastJsonFrame(await tl.text());
    const tools = body?.result?.tools;
    if (!Array.isArray(tools)) return { read: false, error: `tools/list returned no tools (HTTP ${tl.status})` };
    return {
      read: true,
      count: tools.length,
      names: tools.map((t) => t.name).sort(),
      texts: tools.map((t) => ({ name: t.name, description: String(t.description || '') })),
      blob: JSON.stringify(tools),
      serverVersion: initBody?.result?.serverInfo?.version || null,
    };
  } catch (e) {
    return { read: false, error: String(e?.message || e) };
  }
}

async function gh(pathname) {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': SELF_UA, 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const r = await fetch(`https://api.github.com${pathname}`, { headers, signal: AbortSignal.timeout(20000) });
    const json = r.ok ? await r.json() : null;
    return { ok: r.ok, status: r.status, json };
  } catch (e) {
    return { ok: false, status: 0, json: null, error: String(e?.message || e) };
  }
}

// ── readers: each returns an observation for judge() ───────────────────────

async function readCanon() {
  let lastBody = null;
  let lastErr = '';
  for (let i = 0; i < 4; i += 1) {
    const r = await fetchText(bust(`${ORIGIN}/api/v1/canon/phrases`), { ua: SELF_UA, accept: 'application/json' });
    if (r.ok) {
      try {
        lastBody = JSON.parse(r.text);
        const u = usableCanon(lastBody);
        if (u.canon) return { read: true, canon: u.canon, attempts: i + 1 };
        if (u.verdict === 'fail') {
          return { read: false, error: `canon source marker "(${u.marker})" is not one refresh-canon-phrases.mjs knows. Teach KNOWN_MARKERS before trusting it` };
        }
      } catch (e) {
        lastErr = `not JSON (${String(e?.message || e)})`;
      }
    } else {
      lastErr = `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}`;
    }
    if (i < 3) await sleep(5000);
  }
  return {
    read: false,
    error: lastBody ? `canon never answered live in 4 reads (last source "${lastBody.source}")` : `canon unreachable: ${lastErr}`,
  };
}

async function readOurPage(key) {
  const s = SINKS[key];
  const r = await fetchText(bust(`${ORIGIN}${s.path}`), { ua: SELF_UA });
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  const text = s.path.endsWith('.json') ? r.text : visibleText(r.text);
  if (!IDENTITY_RE.test(text)) return { read: false, error: 'no DC Hub identity on the page' };
  return { read: true, floors: facilityFloors(text), toolClaims: toolClaims(text), banned: bannedClaims(text) };
}

async function readMcpJson() {
  const r = await fetchText(bust(`${ORIGIN}/.well-known/mcp.json`), { ua: SELF_UA, accept: 'application/json' });
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  let j;
  try { j = JSON.parse(r.text); } catch { return { read: false, error: 'not JSON' }; }
  const n = Array.isArray(j.tools) ? j.tools.length : null;
  const extra = [];
  if (Number.isInteger(j.tools_count) && n != null && n !== j.tools_count) extra.push(`tools_count ${j.tools_count} but tools[] lists ${n}`);
  return {
    read: true,
    tools: Number.isInteger(j.tools_count) ? j.tools_count : n,
    version: j.version || null,
    floors: facilityFloors(r.text),
    toolClaims: toolClaims(r.text),
    banned: bannedClaims(r.text),
    extra,
  };
}

export async function readReadme() {
  const r = await fetchText(bust(README_URL), { ua: SELF_UA, accept: 'text/plain' });
  if (!r.ok) return { read: false, error: `HTTP ${r.status}` };
  return { read: true, floors: facilityFloors(r.text), toolClaims: toolClaims(r.text), banned: bannedClaims(r.text) };
}

export async function readProjectDescription() {
  const r = await fetchText(PROJECT_API_URL, { ua: SELF_UA, accept: 'application/json' });
  if (!r.ok) return { read: false, error: `GitLab API HTTP ${r.status}` };
  let j;
  try { j = JSON.parse(r.text); } catch { return { read: false, error: 'GitLab API returned no JSON' }; }
  const d = String(j?.description || '');
  return { read: true, floors: facilityFloors(d), toolClaims: toolClaims(d), banned: bannedClaims(d) };
}

async function readOfficial(ssot) {
  const ns = String(ssot.serverName || '').split('/')[0];
  const r = await fetchText(
    `https://registry.modelcontextprotocol.io/v0/servers?search=${encodeURIComponent(ns)}&version=latest&limit=100`,
    { ua: SELF_UA, accept: 'application/json' },
  );
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  let body;
  try { body = JSON.parse(r.text); } catch { return { read: false, error: 'not JSON' }; }
  const o = pickOfficial(body, ssot.serverName);
  if (!o.found) return { read: false, error: `${ssot.serverName} has no isLatest entry in the search response` };
  const extra = [];
  if (o.status && o.status !== 'active') extra.push(`status ${o.status}`);
  for (const other of o.others) {
    if (other.status === 'active') extra.push(`second ACTIVE name ${other.name}@${other.version}: two canonical entries`);
  }
  return {
    read: true, tools: o.toolCount, version: o.version, publishedAt: o.publishedAt,
    floors: facilityFloors(o.description), banned: bannedClaims(o.description), extra,
    info: o.others.length ? `other names: ${o.others.map((x) => `${x.name}@${x.version} (${x.status})`).join(', ')}` : '',
  };
}

async function readSmithery(ssot) {
  const r = await fetchText(bust('https://registry.smithery.ai/servers/azmartone67/dchub'), { accept: 'application/json' });
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  let j;
  try { j = JSON.parse(r.text); } catch { return { read: false, error: 'not JSON' }; }
  if (!Array.isArray(j.tools)) return { read: false, error: 'registry record has no tools array' };
  const desc = String(j.description || '');
  const blob = `${JSON.stringify(j.tools)}\n${desc}`;
  const extra = [];
  if (Array.isArray(ssot.toolNames)) {
    const got = new Set(j.tools.map((t) => t?.name));
    const missing = ssot.toolNames.filter((n) => !got.has(n));
    const retired = [...got].filter((n) => !ssot.toolNames.includes(n));
    if (missing.length) extra.push(`missing live tool(s): ${missing.slice(0, 6).join(', ')}`);
    if (retired.length) extra.push(`still lists tool(s) live no longer serves: ${retired.slice(0, 6).join(', ')}`);
  }
  return {
    read: true, tools: j.tools.length, floors: facilityFloors(blob),
    toolClaims: toolClaims(desc), banned: bannedClaims(blob), extra,
    staleTools: staleToolTexts(ssot.toolTexts, { map: toolRecordMap(j.tools) }),
  };
}

async function readGlama(key, ssot) {
  const r = await fetchText(bust(SINKS[key].url));
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  if (!/dchub/i.test(r.text)) return { read: false, error: 'no DC Hub identity on the page' };
  const obs = observeGlama(r.text);
  // Tool text lives on the listing's schema page, not the overview.
  if (SINKS[key].schema && ssot?.toolTexts) {
    const sr = await fetchText(bust(SINKS[key].schema));
    if (sr.ok) obs.staleTools = staleToolTexts(ssot.toolTexts, { text: sr.text });
    else obs.info = [obs.info, `schema page unread (HTTP ${sr.status}), tool text not judged`].filter(Boolean).join('; ');
  }
  return obs;
}

/** One Glama page: the badge for the tool count, and floors / banned copy from
 *  the body AND the <head> card (meta, og, twitter, JSON-LD). The body alone
 *  missed a card that disagreed with it (QA 2026-09-25). Tool claims come only
 *  from the meta card: the body's AI review quotes old counts by design. */
export function observeGlama(html) {
  const badge = glamaBadge(html);
  const text = `${stripChangelogDiffs(visibleText(html))}\n${headText(html)}`;
  const rel = glamaLatestRelease(html);
  return {
    read: true, tools: badge, floors: facilityFloors(text), banned: bannedClaims(text),
    toolClaims: toolClaims(metaCardText(html)),
    extra: badge == null ? ['no "Available Tools" badge: Glama has not introspected a build'] : [],
    info: rel ? `newest Glama release ${rel.version} at ${rel.at} (Glama's own counter)` : '',
  };
}

async function readMcpServers(ssot) {
  const r = await fetchText(bust(SINKS.mcpservers_org.url));
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  return observeMcpServers(r.text, ssot, SINKS.mcpservers_org.slug);
}

async function readGlamaDuplicate() {
  const r = await fetchText(bust(SINKS.glama_duplicate.url));
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  return observeGlamaDuplicate(r.text);
}

async function readPulse() {
  const r = await fetchText(bust(SINKS.pulsemcp.url));
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  const text = visibleText(r.text);
  if (!/cloud\.dchub\/mcp-server|DC Hub/.test(text)) return { read: false, error: 'no DC Hub identity (bot wall?)' };
  return { read: true, floors: facilityFloors(text), toolClaims: toolClaims(text), banned: bannedClaims(text) };
}

async function readLobe(ssot) {
  const r = await fetchText(bust(SINKS.lobehub.url), { accept: 'application/json' });
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  let j;
  try { j = JSON.parse(r.text); } catch { return { read: false, error: 'not JSON' }; }
  if (!IDENTITY_RE.test(String(j.identifier || j.name || ''))) return { read: false, error: 'record is not ours' };
  const prose = `${j.description || ''}\n${j.overview || ''}`;
  return {
    read: true,
    tools: Number.isInteger(j.toolsCount) ? j.toolsCount : null,
    version: j.version || null,
    floors: facilityFloors(`${prose}\n${JSON.stringify(j.tools || [])}`),
    toolClaims: toolClaims(prose),
    banned: bannedClaims(prose),
    staleTools: staleToolTexts(ssot?.toolTexts, { map: toolRecordMap(j.tools) }),
  };
}

async function readHive(ssot) {
  const r = await fetchText(bust(SINKS.mcphive.url));
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  const item = hiveItem(r.text);
  if (!item) return { read: false, error: 'DC Hub is not in the provider page item list' };
  return {
    read: true, floors: facilityFloors(item.description), toolClaims: toolClaims(item.description),
    banned: bannedClaims(item.description),
    // The provider page's payload carries every tool's text, beside other providers' records.
    staleTools: staleToolTexts(ssot?.toolTexts, { text: r.text }),
  };
}

async function readMcpSo(key, ssot) {
  const r = await fetchText(bust(SINKS[key].url));
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  const text = visibleText(r.text);
  if (!IDENTITY_RE.test(text)) return { read: false, error: 'no DC Hub identity on the page' };
  return { read: true, floors: facilityFloors(text), toolClaims: toolClaims(text), banned: bannedClaims(text),
    staleTools: staleToolTexts(ssot?.toolTexts, { text: r.text }) };
}

/** MCP Hunter publishes the tools/list it measured once, as markdown beside the
 *  page: "- name (read-only): description". Only the tool text is judged. */
async function readHunter(ssot) {
  const r = await fetchText(bust(SINKS.mcp_hunter.md));
  if (!r.ok) return { read: false, error: `HTTP ${r.status}${r.error ? ` ${r.error}` : ''}` };
  if (!IDENTITY_RE.test(r.text)) return { read: false, error: 'no DC Hub identity on the page' };
  return { read: true, staleTools: staleToolTexts(ssot?.toolTexts, { text: r.text }) };
}

/** Our open listing PRs on other people's curated lists. Prospecting babysits
 *  them; this only says which ones now carry stale numbers in their diff. */
async function readListingPrs() {
  const q = encodeURIComponent(`is:pr is:open author:${PR_AUTHOR} -user:${PR_AUTHOR}`);
  const s = await gh(`/search/issues?q=${q}&per_page=50`);
  if (!s.ok) return { read: false, error: `GitHub search HTTP ${s.status}` };
  const prs = [];
  for (const it of s.json?.items || []) {
    const repo = String(it.repository_url || '').split('/repos/')[1];
    if (!repo) continue;
    const f = await gh(`/repos/${repo}/pulls/${it.number}/files?per_page=30`);
    const added = f.ok
      ? (f.json || []).map((x) => String(x.patch || '').split('\n')
        .filter((l) => l.startsWith('+') && !l.startsWith('+++')).join('\n')).join('\n')
      : '';
    const text = `${it.title}\n${added}`;
    // ★ No "owner/repo#N" anywhere this lands. GitHub turns that spelling, in
    // an issue body or comment, into a cross-reference on the OTHER repo's PR,
    // so every refresh would post "mentioned this" on a maintainer's queue.
    prs.push({
      key: `pr:${repo}/${it.number}`, label: `${repo} PR ${it.number}`, url: it.html_url,
      obs: f.ok
        ? { read: true, floors: facilityFloors(text), toolClaims: toolClaims(text), banned: bannedClaims(text) }
        : { read: false, error: `files HTTP ${f.status}` },
    });
  }
  return { read: true, prs };
}

// ── the /mcp/directories rows (canonical/directories.json) ────────────────
// ★2026-10-24. /mcp/directories and the /mcp-standing tracker tell the public
// DC Hub is listed on every row marked "live". dchub-backend
// routes/mcp_standing_scan.py already opens every one of those pages every 6
// hours and stores the result (Live / Not found / Updating / Pending), but it
// only RENDERS a dropped row; nobody was told. This sweep reads that stored
// measurement from GET /api/v1/mcp/standing and puts a row the scan found
// missing into the prospecting issue. It does not fetch the pages itself: one
// measurer, so the page and this issue can never disagree about a listing.
// It never edits the file; a person flips the row.
export const DIRECTORIES_FILE = 'canonical/directories.json';
export const STANDING_PATH = '/api/v1/mcp/standing';
// The scan runs every 6h; past this the measurement is too old to act on.
export const DIRECTORY_SCAN_MAX_AGE_H = 14;

// ── upstream stalls (2026-10-27) ────────────────────────────────────────
// A listing can be behind because the DIRECTORY has stopped updating, not
// because of anything on our side. Measured 2026-10-27: geminicli.com's gallery
// data file was last modified Fri 16 Oct 2026 02:36 UTC (2,198 entries, newest
// lastUpdated 2026-10-15) and every entry was frozen, ours at lastUpdated
// 2026-10-07. Nobody can fix that per listing, so a row whose directory has a
// measurably stale data file is listed as "waiting on the directory", not as a
// fix item, and does not hold the prospecting issue open. The stall is MEASURED
// every sweep from the file's Last-Modified header, never remembered: when the
// directory updates, the note disappears on its own, and if the card is still
// behind after that the row is a fix item again.
export const UPSTREAM_DATA = Object.freeze({
  'gemini-cli': Object.freeze({
    url: 'https://geminicli.com/extensions.json',
    label: "the Gemini CLI gallery's data file",
    staleAfterDays: 3,
    tracked: 'https://github.com/google-gemini/gemini-cli/issues/29791',
  }),
});

/** { stalled, since, ageDays } from a Last-Modified value, or null when it
 *  cannot be judged (missing, unparseable, or in the future). Unknown is never
 *  "stalled": the row then stays a fix item. */
export function upstreamStall(lastModified, now = Date.now(), staleAfterDays = 3) {
  const at = Date.parse(lastModified || '');
  if (!Number.isFinite(at) || at > now) return null;
  const ageDays = (now - at) / 86400000;
  return { stalled: ageDays > staleAfterDays, since: new Date(at).toISOString().slice(0, 10), ageDays: Math.floor(ageDays) };
}

async function fetchLastModified(url, timeoutMs = 20000) {
  try {
    const r = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': BROWSER_UA }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    const lm = r.headers.get('last-modified');
    return { ok: r.ok && !!lm, status: r.status, lastModified: lm || null };
  } catch (e) {
    return { ok: false, status: 0, lastModified: null, error: String(e?.message || e) };
  }
}

/** Mark rows whose directory data file is stalled. Only rows with something to
 *  fix are looked up, and each data file is read once per sweep. `lm` is
 *  injectable for tests. */
export async function annotateUpstream(rows, now = Date.now(), lm = fetchLastModified) {
  const seen = new Map();
  for (const { row, obs } of rows) {
    const cfg = UPSTREAM_DATA[row.id];
    if (!cfg || !obs?.fieldReview?.actionable?.length) continue;
    if (!seen.has(cfg.url)) seen.set(cfg.url, await lm(cfg.url));
    const got = seen.get(cfg.url);
    const stall = got?.ok ? upstreamStall(got.lastModified, now, cfg.staleAfterDays) : null;
    if (stall?.stalled) obs.upstream = { ...stall, label: cfg.label, tracked: cfg.tracked, url: cfg.url };
  }
  return rows;
}

/** What a Live listing page SHOWS, as the backend scan measured it (dchub-backend
 *  routes/mcp_standing_scan.py `listing_fields`, 2026-10-27). Two tiers:
 *    actionable  version_behind, endpoint_retired. Someone can fix them and they
 *                keep the prospecting issue open.
 *    review      version_ahead, tools_other_count. Listed for a look, never
 *                opens or holds the issue: a list page prints other servers' tool
 *                counts, and "ahead" is a question about our own publishing.
 *  A field the page does not show is not in `review` at all, so it never lands
 *  here. Null when the scan row carries nothing to report (an older backend). */
export function scanFieldReview(row, canon = null) {
  const f = row?.check?.fields;
  const codes = Array.isArray(f?.review) ? f.review : [];
  if (!codes.length) return null;
  const cv = canon?.version ? `v${canon.version}` : 'canon';
  const msg = {
    version_behind: () => `shows v${f.version?.shown}, canon is ${cv}`,
    endpoint_retired: () => `lists a retired connection URL (${(f.endpoint?.retired || []).join(', ') || 'a Smithery proxy URL'})`,
    version_ahead: () => `shows v${f.version?.shown}, ahead of the published ${cv}`,
    tools_other_count: () => `prints ${(f.tools?.claimed || []).join('/')} tools near our name (canon ${canon?.tools ?? '?'}); may be another server's count`,
  };
  const pick = (names) => codes.filter((c) => names.includes(c) && msg[c]).map((c) => msg[c]());
  const actionable = pick(['version_behind', 'endpoint_retired']);
  const review = pick(['version_ahead', 'tools_other_count']);
  return actionable.length || review.length ? { actionable, review } : null;
}

/** Rows whose page shows something fixable (behind version, retired URL). This is
 *  the number the workflow reads to keep the prospecting issue open. */
export function fieldActionCount(results) {
  return results.filter((r) => r.kind === 'directory' && r.obs?.fieldReview?.actionable?.length && !r.obs?.upstream?.stalled).length;
}

/** One stored scan row as an observation. Only a measured miss is drift; a field
 *  mismatch on a found page rides along as `fieldReview` and is not drift. */
export function observeScannedRow(row, canon = null) {
  const disp = row?.display;
  if (disp === 'Not found') {
    const st = row?.check?.http_status;
    return { read: true, extra: [`the 6-hourly scan did not find DC Hub on the page${st ? ` (HTTP ${st})` : ''}, but /mcp/directories still shows it live`] };
  }
  if (disp === 'Live') {
    const fieldReview = scanFieldReview(row, canon);
    return fieldReview ? { read: true, info: 'scan found DC Hub', fieldReview } : { read: true, info: 'scan found DC Hub' };
  }
  return null;   // Pending / Updating / Checking: nothing to judge
}

/** The scan's directory block → rows to report, or why it cannot be used.
 *  `liveIds` (the rows live in the file on main now) drops rows flipped since
 *  the scan: milisp went unverified 2026-10-24 00:25Z, 1h after a scan that
 *  still had it, and must not be reported as shown live. */
export function directoriesFromStanding(body, now = Date.now(), liveIds = null) {
  const d = body?.measured?.directories;
  if (!d || !Array.isArray(d.rows) || !d.rows.length) return { read: false, error: 'standing has no directory scan yet' };
  const at = Date.parse(d.as_of || '');
  if (!Number.isFinite(at)) return { read: false, error: 'directory scan has no as_of' };
  const ageH = (now - at) / 3600000;
  if (ageH > DIRECTORY_SCAN_MAX_AGE_H) return { read: false, error: `directory scan is ${Math.round(ageH)}h old (scan runs every 6h)` };
  const rows = [];
  for (const r of d.rows) {
    if (liveIds && !liveIds.has(r.id)) continue;
    const obs = observeScannedRow(r, d.canon || null);
    if (obs) rows.push({ row: { id: r.id, name: r.name, listing_url: r.listing_url }, obs });
  }
  return { read: true, rows, asOf: d.as_of };
}

async function readDirectories() {
  const r = await fetchText(bust(`${ORIGIN}${STANDING_PATH}`), { ua: SELF_UA, accept: 'application/json', timeoutMs: 30000 });
  if (!r.ok) return { read: false, error: `${STANDING_PATH} HTTP ${r.status || r.error}` };
  const file = readJson(DIRECTORIES_FILE);
  const liveIds = Array.isArray(file?.directories)
    ? new Set(file.directories.filter((x) => x?.status === 'live').map((x) => x.id)) : null;
  let body;
  try { body = JSON.parse(r.text); } catch { return { read: false, error: `${STANDING_PATH} returned no JSON` }; }
  return directoriesFromStanding(body, Date.now(), liveIds);
}

async function readRunContext() {
  const runs = {};
  for (const [lane, file] of Object.entries(WORKFLOWS)) {
    const r = await gh(`/repos/${REPO}/actions/workflows/${file}/runs?per_page=5`);
    if (!r.ok) return { runs: null, openHealPrs: null, error: `${file}: HTTP ${r.status}` };
    runs[lane] = (r.json?.workflow_runs || []).map((w) => ({
      created_at: w.created_at, status: w.status, conclusion: w.conclusion, event: w.event, html_url: w.html_url,
    }));
  }
  const p = await gh(`/repos/${REPO}/pulls?state=open&per_page=100`);
  const openHealPrs = p.ok
    ? (p.json || []).filter((x) => String(x?.head?.ref || '').startsWith('bot/canon-sync-'))
      .map((x) => ({ number: x.number, created_at: x.created_at, url: x.html_url }))
    : null;
  return { runs, openHealPrs };
}

async function readIssue() {
  // ★2026-10-23 a null here used to reach the workflow as "no issue", which
  // CREATED one: #1109 opened on 2026-10-22 while #816 was still open. A
  // failed read now sets issue_lookup=failed and the workflow touches nothing.
  // The oldest matching issue is the one kept, so a duplicate never takes over.
  const r = await gh(`/repos/${REPO}/issues?state=open&labels=prospecting&per_page=100`);
  if (!r.ok) return null;
  const it = (r.json || []).filter((i) => i.title === ISSUE_TITLE && !i.pull_request)
    .sort((a, b) => a.number - b.number)[0];
  return it ? { number: it.number, body: it.body || '' } : { number: null, body: null };
}

// ── rendering ──────────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/** Adds Capacity Source to the single source only while listings are live. */
export function attachCapacity(ssot, res) {
  const capacity = capacityPointersEnabled() ? capacitySummaryFromHttp(res) : null;
  if (ssot && isCapacityLive(capacity)) ssot.capacity = capacity;   // absent, not null, while dormant
  return ssot;
}

export function pasteLine(ssot) {
  const parts = [
    'MCP tools',   // owner 2026-11-22: no tool count either
    FACILITY_MAP_PROSE,   // the count is withdrawn (owner decision 2026-09-27)
    // Owner 2026-11-21/22: no market or deal count in listing copy.
    'markets scored daily (DCPI)',
    'tracked M&A deals',
  ].filter(Boolean);
  // Capacity Source joins the line only while GET /api/v1/listings/summary
  // reports live listings. Unknown or zero leaves the line byte-identical.
  const cap = capacityPointersEnabled() && isCapacityLive(ssot.capacity) ? capacityPasteClause(ssot.capacity) : null;
  return `DC Hub: live data-center, power-grid, fiber and gas infrastructure data for AI agents. ${parts.join(', ')}.${cap ? ` ${cap}` : ''} Remote MCP: https://dchub.cloud/mcp`;
}

export function renderIssue({ ssot, results, stuck, plan, generatedAt, scope }) {
  const byKey = new Map(results.map((r) => [r.key, r]));
  // A GitHub PR URL is rendered as code, never as a link, for the same
  // cross-reference reason given in readListingPrs().
  const where = (r) => {
    if (!r.url) return esc(r.label);
    return r.key.startsWith('pr:') ? `${esc(r.label)} \`${r.url}\`` : `[${esc(r.label)}](${r.url})`;
  };
  const line = (r) => `| ${where(r)} | ${esc(r.verdict.reasons.join('; '))} | ${esc(r.fix)} |`;
  const out = [];
  out.push(`<!-- ecosystem-sync:stuck=${stuck.join(',')} -->`);
  out.push('## What the listings say, against what DC Hub serves');
  out.push('');
  out.push(`**Single source, read ${generatedAt} (${scope} sweep):** ${ssot.tools ?? 'UNREAD'} tools from live \`tools/list\` · `
    + `${ssot.facilities ?? 'UNREAD'} facilities from \`/api/v1/canon/phrases\` (live only) · server.json ${ssot.version} · `
    + `MCP packs from What's New: ${ssot.packs?.length ? ssot.packs.join(', ') : 'UNREAD'}`);
  if (ssot.notes?.length) out.push(`\n> ${ssot.notes.join('\n> ')}`);
  out.push('');
  out.push('### Stuck on a manual step (prospecting)');
  const manual = stuck.map((k) => byKey.get(k)).filter(Boolean);
  if (manual.length) {
    out.push('| listing | what it says now | what fixes it |', '|---|---|---|');
    for (const r of manual) out.push(line(r));
    out.push('', 'Paste-ready line, generated from the single source. It names no price; if a listing must state one, the only public price is the $10 one-time pack of 1,000 API credits (no monthly plan price, no launch offer):', '', '```', pasteLine(ssot), '```');
    out.push('', 'For an open PR on a curated list, update THAT PR in place. A second PR reads as a duplicate to those bots.');
  } else {
    out.push('Nothing. Every listing a person has to edit matches the live source.');
  }
  const ours = results.filter((r) => r.kind === 'ours' && r.verdict.state === 'drift');
  out.push('', '### DC Hub surfaces behind the source (ours to fix, not prospecting)');
  if (ours.length) {
    out.push('| surface | what it says now | where it is fixed |', '|---|---|---|');
    for (const r of ours) out.push(line(r));
  } else {
    out.push('None.');
  }
  const dirs = results.filter((r) => r.kind === 'directory');
  if (dirs.length) {
    const changed = dirs.filter((r) => r.verdict.state === 'drift');
    const unreadDirs = dirs.filter((r) => r.verdict.state === 'unreadable');
    out.push('', '### /mcp/directories rows that no longer match the page (ours to fix)');
    out.push(`${dirs.length - changed.length - unreadDirs.length} of ${dirs.length} live rows in \`canonical/directories.json\` were found by the 6-hourly listing scan (\`${STANDING_PATH}\`)`
      + `${unreadDirs.length ? `; ${unreadDirs.length} could not be read (${unreadDirs.map((r) => esc(r.label)).join(', ')})` : ''}.`);
    if (changed.length) {
      out.push('', '| row | what the page shows now | where it is fixed |', '|---|---|---|');
      for (const r of changed) out.push(line(r));
    }
  }
  const fieldRows = results.filter((r) => r.kind === 'directory' && r.obs?.fieldReview);
  const fieldActAll = fieldRows.filter((r) => r.obs.fieldReview.actionable.length);
  const fieldWait = fieldActAll.filter((r) => r.obs.upstream?.stalled);
  const fieldAct = fieldActAll.filter((r) => !r.obs.upstream?.stalled);
  const fieldLook = fieldRows.filter((r) => r.obs.fieldReview.review.length);
  if (fieldAct.length || fieldLook.length || fieldWait.length) {
    out.push('', '### Listing details that differ from canon (from the same 6-hourly scan)');
    out.push('Only fields a page shows are compared; a page that does not show a version, tool count or URL is not listed. '
      + 'A listing that is live is still live.');
    if (fieldAct.length) {
      out.push('', '| listing | what the page shows now | fix |', '|---|---|---|');
      for (const r of fieldAct) {
        out.push(`| ${where(r)} | ${esc(r.obs.fieldReview.actionable.join('; '))} | ${esc('refresh request or listing edit at the directory; the source is server.json in this repo')} |`);
      }
    }
    if (fieldWait.length) {
      out.push('', 'Waiting on the directory (nothing to fix on the listing; not counted, never holds this issue open):');
      for (const r of fieldWait) {
        const u = r.obs.upstream;
        out.push(`- ${where(r)}: ${esc(r.obs.fieldReview.actionable.join('; '))}. ${esc(u.label.charAt(0).toUpperCase() + u.label.slice(1))} has not changed since ${u.since} (${u.ageDays} days), so every entry in it is frozen. Tracked at ${u.tracked}. This line goes away when the directory updates; if the card is still behind after that, the row returns as a fix item.`);
      }
    }
    if (fieldLook.length) {
      out.push('', 'For a look (not counted, never holds this issue open):');
      for (const r of fieldLook) out.push(`- ${where(r)}: ${esc(r.obs.fieldReview.review.join('; '))}`);
    }
  }
  const waiting = results.filter((r) => r.verdict.state === 'drift' && !stuck.includes(r.key) && !['ours', 'watch', 'directory'].includes(r.kind));
  if (waiting.length) {
    out.push('', '### Catching up on their own (inside the re-crawl or publish window)');
    for (const r of waiting) out.push(`- ${esc(r.label)}: ${esc(r.verdict.reasons.join('; '))}`);
  }
  // Verify-only listings are reported, never escalated: nothing we can call
  // reaches them, they have no self-serve edit, and nobody is asked to email one.
  const watched = results.filter((r) => r.kind === 'watch' && r.verdict.state === 'drift');
  if (watched.length) {
    out.push('', '### Verify-only (watched every full sweep; nobody is asked to act)');
    for (const r of watched) out.push(`- ${where(r)}: ${esc(r.verdict.reasons.join('; '))}. ${esc(r.fix)}`);
  }
  const unread = results.filter((r) => r.verdict.state === 'unreadable' && r.kind !== 'directory');
  if (unread.length) {
    out.push('', '### Could not read this sweep (not counted as drift, not counted as clean)');
    for (const r of unread) out.push(`- ${esc(r.label)}: ${esc(r.verdict.reasons.join('; '))}`);
  }
  const ok = results.filter((r) => r.verdict.state === 'in_sync' && r.kind !== 'directory')
    .map((r) => (r.verdict.notes?.length ? `${r.label} (${esc(r.verdict.notes.join('; '))})` : r.label));
  if (ok.length) out.push('', `### In sync\n${ok.join(' · ')}`);
  out.push('', '### Lanes this cycle');
  for (const [lane, p] of Object.entries(plan)) {
    out.push(`- **${WORKFLOWS[lane]}**: ${p.dispatch ? 'DISPATCHED' : 'held'}. ${esc(p.why)}`);
  }
  out.push('', '_Maintained by `.github/workflows/ecosystem-sync.yml`: a core check every 30 minutes and a full listing sweep every 2 hours. '
    + 'Listings with an API are republished by the lanes above. This issue lists only what needs a person, comments only when that list grows, and closes itself when nothing is left._');
  return `${out.join('\n')}\n`;
}

// ── main ───────────────────────────────────────────────────────────────────

function readJson(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return null; }
}

function setOutput(k, v) {
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${String(v ?? '').replace(/\r?\n/g, ' ')}\n`);
  }
}

function parseArgs(argv) {
  const a = { scope: 'auto', out: 'ecosystem-sync' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--scope') a.scope = argv[++i];
    else if (argv[i] === '--out') a.out = argv[++i];
  }
  return a;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const started = new Date();
  const scope = resolveScope(args.scope, started);
  const serverJson = readJson('server.json') || {};
  const snapshot = readJson('canonical/canon_phrases.json');
  let repoPacks = [];
  try {
    repoPacks = fs.readdirSync(path.join(ROOT, 'integrations', 'packs'))
      .filter((f) => f.endsWith('.json') && !f.endsWith('.managed-agent.json'))
      .map((f) => f.replace(/\.json$/, '')).sort();
  } catch { /* no packs dir */ }

  // 1. the single source
  // The fourth read is Capacity Source's public summary. It never judges a
  // sink and never plans a heal; it only lets the paste line name live
  // listings. Any non-200 (the route 404s until the backend ships it) is
  // unknown, and unknown or zero leaves every output byte-identical.
  const [canonR, liveR, wnR, capR] = await Promise.all([
    readCanon(),
    mcpToolList(`${ORIGIN}/mcp`),
    fetchText(bust(`${ORIGIN}/api/v1/whats-new`), { ua: SELF_UA, accept: 'application/json' }),
    capacityPointersEnabled()
      ? fetchText(bust(`${ORIGIN}${CAPACITY_SUMMARY_PATH}`), { ua: SELF_UA, accept: 'application/json', timeoutMs: 10000 })
      : Promise.resolve(null),
  ]);
  let packs = null;
  if (wnR.ok) { try { packs = packCodes(JSON.parse(wnR.text)); } catch { packs = null; } }
  const c = canonR.read ? canonR.canon : {};
  const ssot = {
    tools: liveR.read ? liveR.count : null,
    toolNames: liveR.read ? liveR.names : null,
    toolTexts: liveR.read ? withManifestTexts(liveR.texts, readJson('mcp-server.json')) : null,
    facilities: c.facilities || null,
    deals: c.deals || null,
    markets: c.markets || null,
    version: serverJson.version || null,
    serverName: serverJson.name || 'cloud.dchub/mcp-server',
    packs,
    notes: [],
  };
  attachCapacity(ssot, capR);
  if (!canonR.read) ssot.notes.push(`canon not usable: ${canonR.error}. Floors are UNMEASURED this cycle, so no heal is planned from them (facility floors are still judged: the count is withdrawn, whatever canon says).`);
  if (!liveR.read) ssot.notes.push(`live tools/list unreadable: ${liveR.error}. Tool counts are UNMEASURED this cycle.`);
  if (canonR.read && liveR.read && canonR.canon.tools !== liveR.count) {
    ssot.notes.push(`canon says ${canonR.canon.tools} tools while live tools/list serves ${liveR.count}.`);
  }
  if (liveR.read && liveR.serverVersion && ssot.version && liveR.serverVersion !== ssot.version) {
    ssot.notes.push(`live serverInfo ${liveR.serverVersion} differs from server.json ${ssot.version}.`);
  }
  if (packs && repoPacks.length && packs.join(',') !== repoPacks.join(',')) {
    ssot.notes.push(`What's New announces packs [${packs.join(', ')}] but integrations/packs carries [${repoPacks.join(', ')}].`);
  }

  // 2. the sinks
  const readers = {
    official: () => readOfficial(ssot),
    smithery: () => readSmithery(ssot),
    mcp_json: () => readMcpJson(),
    server_card: () => readOurPage('server_card'),
    llms_txt: () => readOurPage('llms_txt'),
    agents_md: () => readOurPage('agents_md'),
    agent_card: () => readOurPage('agent_card'),
    openapi: () => readOurPage('openapi'),
    connect: () => readOurPage('connect'),
    integrations: () => readOurPage('integrations'),
    mcp_standing: () => readOurPage('mcp_standing'),
    readme: () => readReadme(),
    gh_description: () => readProjectDescription(),
    glama_connector: () => readGlama('glama_connector', ssot),
    glama_server: () => readGlama('glama_server', ssot),
    pulsemcp: () => readPulse(),
    mcpservers_org: () => readMcpServers(ssot),
    glama_duplicate: () => readGlamaDuplicate(),
    lobehub: () => readLobe(ssot),
    mcphive: () => readHive(ssot),
    mcp_hunter: () => readHunter(ssot),
    mcp_so: () => readMcpSo('mcp_so', ssot),
    mcp_so_secondary: () => readMcpSo('mcp_so_secondary', ssot),
  };
  const keys = sinksToRead(Object.keys(readers), scope);
  const observe = async (k) => {
    const obs = await readers[k]();
    return {
      key: k, label: SINKS[k].label, kind: SINKS[k].kind, fix: SINKS[k].fix,
      url: SINKS[k].page || SINKS[k].url || (SINKS[k].path ? `${ORIGIN}${SINKS[k].path}` : null),
      obs, verdict: judge(obs, ssot, { kind: SINKS[k].kind }),
    };
  };
  let results = await Promise.all(keys.map(observe));

  // A single read is not a verdict for a surface that can flap: registry
  // projections lag their own writes, and a backend replica answers from a cold
  // cache for its first minutes. Re-read once before anything acts on drift.
  const toConfirm = results.filter((r) => r.verdict.state === 'drift' && (r.kind === 'ours' || r.kind === 'push'));
  if (toConfirm.length) {
    await sleep(CONFIRM_DELAY_MS);
    const again = new Map((await Promise.all(toConfirm.map((r) => observe(r.key)))).map((r) => [r.key, r]));
    results = results.map((r) => again.get(r.key) || r);
  }

  if (scope === 'full') {
    const prs = await readListingPrs();
    if (prs.read) {
      for (const p of prs.prs) {
        results.push({
          key: p.key, label: p.label, kind: 'manual', url: p.url,
          fix: 'our open PR on a curated list. Refresh it in place with the paste-ready line',
          obs: p.obs, verdict: judge(p.obs, ssot, { kind: 'manual' }),
        });
      }
    } else {
      results.push({ key: 'listing_prs', label: 'open listing PRs', kind: 'manual', fix: '', obs: prs, verdict: judge(prs, ssot) });
    }
    const dirs = await readDirectories();
    if (dirs.read) {
      await annotateUpstream(dirs.rows);
      for (const { row, obs } of dirs.rows) {
        results.push({
          key: `dir:${row.id}`, label: row.name || row.id, kind: 'directory', url: row.listing_url,
          fix: `canonical/directories.json row \`${row.id}\``,
          obs, verdict: judge(obs, null, { kind: 'directory' }),
        });
      }
    } else {
      results.push({ key: 'directories', label: DIRECTORIES_FILE, kind: 'directory', fix: '', obs: dirs, verdict: judge(dirs, null) });
    }
  }

  // 3. plan
  const official = results.find((r) => r.key === 'official');
  const smithery = results.find((r) => r.key === 'smithery');
  const healDrift = canonR.read || liveR.read
    ? repoDrift({ snapshot, canon: canonR.read ? canonR.canon : null, serverJson, liveTools: ssot.tools, frozen: readFrozen().frozen })
    : [];
  const registryBehind = official?.verdict.state !== 'unreadable' && official?.obs.version && ssot.version
    && semverCmp(official.obs.version, ssot.version) < 0
    ? `registry serves ${official.obs.version}, server.json on main is ${ssot.version}` : '';
  const smitheryReasons = smithery?.verdict.state === 'drift' ? smithery.verdict.reasons : [];
  const ctx = await readRunContext();
  const plan = planActions({
    healDrift, registryBehind, smitheryReasons, runs: ctx.runs, openHealPrs: ctx.openHealPrs, now: Date.now(),
  });

  // 4. escalate
  const changeTimes = [official?.obs?.publishedAt, snapshot?.retrieved_at].map((t) => Date.parse(t || '')).filter(Number.isFinite);
  const hoursSinceChange = changeTimes.length ? (Date.now() - Math.max(...changeTimes)) / 3600000 : null;
  const stuck = scope === 'full' ? stuckKeys(results, { hoursSinceChange }) : [];
  const issue = scope === 'full' ? await readIssue() : null;
  const fresh = issue ? newlyStuck(stuckMarker(issue.body), stuck) : [];
  const labelOf = new Map(results.map((r) => [r.key, r.label]));

  const unobserved = !canonR.read && !liveR.read;
  const drift = results.filter((r) => r.verdict.state === 'drift');
  const oursDrift = drift.filter((r) => r.kind === 'ours');
  const dirDrift = drift.filter((r) => r.kind === 'directory');
  const generatedAt = started.toISOString().replace(/\.\d+Z$/, 'Z');
  const report = {
    generated_at: generatedAt, scope, ssot, hours_since_change: hoursSinceChange,
    heal_drift: healDrift, registry_behind: registryBehind, plan,
    stuck, newly_stuck: fresh, run_context_error: ctx.error || null,
    results: results.map((r) => ({ key: r.key, label: r.label, kind: r.kind, state: r.verdict.state, reasons: r.verdict.reasons, info: r.obs?.info || '' })),
  };
  const issueBody = renderIssue({ ssot, results, stuck, plan, generatedAt, scope });
  fs.writeFileSync(`${args.out}.json`, `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(`${args.out}.issue.md`, issueBody);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, issueBody);

  // 5. say it
  console.log(`ecosystem-sync ${generatedAt} scope=${scope}`);
  console.log(`  source: ${ssot.tools ?? 'UNREAD'} tools · ${ssot.facilities ?? 'UNREAD'} facilities · server.json ${ssot.version} · packs ${ssot.packs ? ssot.packs.join(',') : 'UNREAD'}`);
  for (const n of ssot.notes) console.log(`  ! ${n}`);
  for (const r of results) {
    const mark = { in_sync: 'ok   ', drift: 'DRIFT', unreadable: '??   ' }[r.verdict.state];
    console.log(`  ${mark} ${r.label.padEnd(34)} ${r.verdict.state === 'in_sync' ? (r.obs?.info || '') : r.verdict.reasons.join('; ')}`);
    if (r.verdict.state === 'drift' && process.env.GITHUB_ACTIONS) {
      console.log(`::warning title=${r.label}::${r.verdict.reasons.join('; ')}`);
    }
    if (r.verdict.state === 'in_sync' && r.verdict.notes?.length && process.env.GITHUB_ACTIONS) {
      console.log(ghWarning(`${r.label}: ${r.verdict.notes.join('; ')} (within ${FLOOR_TOLERANCE * 100}%; refresh it)`));
    }
  }
  for (const [lane, p] of Object.entries(plan)) console.log(`  ${p.dispatch ? 'DISPATCH' : 'hold    '} ${WORKFLOWS[lane]}: ${p.why}`);
  if (scope === 'full') console.log(`  stuck (needs a person): ${stuck.length ? stuck.join(', ') : 'none'}${fresh.length ? ` · NEW: ${fresh.join(', ')}` : ''}`);
  if (scope === 'full') {
    const dirRows = results.filter((r) => r.kind === 'directory');
    console.log(`  directories.json: ${dirRows.filter((r) => r.verdict.state === 'in_sync').length}/${dirRows.length} as recorded · `
      + `${dirDrift.length} changed · ${dirRows.filter((r) => r.verdict.state === 'unreadable').length} unreadable · `
      + `${fieldActionCount(results)} with a field to fix`);
  }

  setOutput('scope', scope);
  setOutput('state', unobserved ? 'unobserved' : (drift.length ? 'drift' : 'ok'));
  setOutput('dispatch_heal', plan.heal.dispatch ? 'yes' : 'no');
  setOutput('dispatch_registry', plan.registry.dispatch ? 'yes' : 'no');
  setOutput('dispatch_smithery', plan.smithery.dispatch ? 'yes' : 'no');
  setOutput('heal_why', plan.heal.why);
  setOutput('registry_why', plan.registry.why);
  setOutput('smithery_why', plan.smithery.why);
  setOutput('stuck_count', stuck.length);
  setOutput('ours_drift_count', oursDrift.length);
  setOutput('directory_drift_count', dirDrift.length);
  setOutput('field_review_count', fieldActionCount(results));
  setOutput('issue_lookup', scope !== 'full' ? 'skipped' : (issue === null ? 'failed' : 'ok'));
  setOutput('newly_stuck', fresh.map((k) => labelOf.get(k) || k).join(', '));
  setOutput('issue_number', issue?.number || '');
  setOutput('issue_title', ISSUE_TITLE);
  setOutput('beat_status', unobserved ? 'awaiting_upstream' : 'success');
  setOutput('beat_note', `${ssot.tools ?? '?'} tools · ${ssot.facilities ?? '?'} · drift ${drift.length} · stuck ${stuck.length} · `
    + `dispatched ${Object.entries(plan).filter(([, p]) => p.dispatch).map(([k]) => k).join('+') || 'none'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`ecosystem-sync crashed: ${e?.stack || e}`);
    process.exit(1);
  });
}
