// light-profile.mjs: the light, front-door-first tool list served at /mcp/light (owner 2026-11-12, 3:18 PM Phoenix).
//
// WHY THIS EXISTS. The default tools/list carries the whole catalogue (95 tools, hundreds of KB) and execute_plan, the
// front door for a question that spans several topics, is one entry among them. A client that loads everything then picks
// a specialist tool or nothing. This path lists ten tools: execute_plan FIRST, described as the front door, then
// discover_tools and the specialists agents most often need.
//
// WHAT THIS PATH DOES, and nothing else (same contract as lib/grok-profile.mjs):
//   . tools/list lists LIGHT_TOOLS only, in that order, each description <= 450 characters, no outputSchema
//     (structuredContent is still returned). inputSchema, annotations and _meta pass through unchanged, so the access
//     and maturity markers stay what /mcp says.
//   . A LISTING SCOPE, NOT AN ENTITLEMENT SCOPE: tools/call on /mcp/light still accepts any DC Hub tool by name and
//     every gate runs on the caller's key exactly as on /mcp, so all 95 tools stay reachable (discover_tools names
//     them). Nothing here reads or writes a key, a trial or a paywall line.
//   . /mcp is NOT changed by this file except through lightForRequest(). DCHUB_LIGHT_FOR_CLI is ON by default
//     (owner 2026-11-12, 10:26 PM Phoenix): a coding-CLI client (GitHub Copilot CLI, Codex CLI, Clono,
//     WorkBuddy, Claude Code, Gemini CLI) gets this list on bare /mcp. Set DCHUB_LIGHT_FOR_CLI=0 to turn that off.
//     /mcp/light always serves this list. Since 2026-11-14 (owner item D2) multi-server IDE hosts (VS Code, Windsurf,
//     Cline; Cursor left the list 2026-11-28 and came back 2026-11-30, option B) get it on bare /mcp as well (DCHUB_LIGHT_FOR_HOSTS, default on), and any caller can ask for the
//     full catalog with ?catalog=full or X-DCHUB-Catalog: full.
//
// No price, no plan name, no count in the descriptions; "Data Center Power Index (DCPI)" is spelled out.

import { PLAN_SUFFIX, stripPlanSuffix } from './dchub-identity.mjs';
import { compactDescription } from './grok-profile.mjs';
import { CLIENT_PATHS } from './client-paths.mjs';

export const LIGHT_PATH = '/mcp/light';
export const LIGHT_PACK_NAME = 'light';
export const LIGHT_DESCRIPTION_MAX = 450;
// Pinned by test/light-profile.test.mjs against the real handler.
export const LIGHT_TOOLS_LIST_MAX_BYTES = 30000;

// execute_plan first, then the discovery exit, then the specialists with the most measured use. Every other tool is
// reachable by name and listed by discover_tools.
export const LIGHT_TOOLS = Object.freeze([
  'execute_plan', 'discover_tools',
  'get_market_dcpi_rank', 'get_grid_intelligence', 'get_interconnection_queue', 'search_facilities',
  'find_sites', 'analyze_site', 'source_capacity', 'get_changes',
]);

export const LIGHT_DESCRIPTIONS = Object.freeze({
  execute_plan: 'FRONT DOOR. Use this first for any data center or energy question: pass the user\'s question '
    + 'unchanged as intent. A rule-based planner (no AI model) picks the lookups, runs them and returns one dated, '
    + 'cited answer with a replay of how it was built. It covers power and grid headroom, interconnection queues, '
    + 'Data Center Power Index (DCPI) market verdicts, fiber and gas access, risk, site selection and data center '
    + 'capacity to buy or lease. The other tools here are specialists for a single lookup; discover_tools lists every '
    + 'DC Hub tool, and each one can be called by name.',
  discover_tools: 'Use this when you are unsure which DC Hub tool fits: the full catalogue by family (facility, market, '
    + 'grid and power, gas, site, fiber, deals and news, saved work, account), optionally filtered by query. Every DC '
    + 'Hub tool can be called by name from here. The full list is at https://dchub.cloud/mcp?catalog=full.',
});

// Coding-CLI identities (User-Agent and/or clientInfo.name):
//   GitHub Copilot CLI: UA copilot-cli/<v>, clientInfo github-copilot-developer
//   Codex CLI:          UA / clientInfo codex-mcp-client/<v>
//   Clono:              UA "Clono (+https://clono.sh)"
//   WorkBuddy:          UA WorkBuddy/<v>
//   Claude Code:        UA claude-code/<v> or "Claude-User (claude-code/<v>; ...)", clientInfo claude-code
//   Gemini CLI:         clientInfo gemini-cli-mcp-client (UA is often generic `node`)
export const LIGHT_CLI_UA = /(?:^|[\s(/])(copilot-cli\/|codex-mcp-client\/|workbuddy\/|clono(?:\s|\/|$)|claude-code(?:\/|[\s;]|$)|gemini-cli(?:-mcp-client)?(?:\/|[\s-]|$))/i;
export const LIGHT_CLI_NAME = /^(copilot-cli|github-copilot-developer|codex-mcp-client|codex-cli|workbuddy|clono|claude-code|gemini-cli-mcp-client|gemini-cli)([\s_/.-]|$)/i;

export function isLightCliIdentity({ userAgent, clientName } = {}) {
  return LIGHT_CLI_UA.test(String(userAgent || '').trim()) || LIGHT_CLI_NAME.test(String(clientName || '').trim());
}

// ON unless explicitly set to 0/false/no/off (same shape as wallOauthLeadOn).
export function lightForCliOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_LIGHT_FOR_CLI) || '').trim());
}

// ── Multi-server IDE hosts (owner item D2, 2026-11-14) ──────────────────────────────────────────────────────────
// The full /mcp tools/list measured 220,410 bytes on 2026-11-14 (96 tools) against 16,617 on /mcp/core and 24,965 on
// /mcp/light. An IDE agent loads every connected server's list into one context and caps the total tool count (Cursor
// warns past 40 tools across all servers, VS Code agent mode caps at 128, Windsurf at 100), so the full catalog crowds
// out the user's other servers. These hosts now get the light list on bare /mcp too, exactly like the coding CLIs.
// The strings each host sends (read from public source, see lib/client-recognition.mjs and server.mjs
// _KNOWN_PLATFORM_FROM_NAME):
//   VS Code (Copilot):   clientInfo "Visual Studio Code" / "Visual Studio Code - Insiders", UA "<that>/<version>"
//   Windsurf:            clientInfo "windsurf-client" or "Windsurf" (Codeium, its former name)
//   Cline:               clientInfo "cline-vscode" or "Cline"
// Directory crawlers and unidentified callers still get the full catalog (their tool counts are what the listings
// publish). Kill switch: DCHUB_LIGHT_FOR_HOSTS=0 (on unless set to 0/false/no/off), separate from the CLI switch.
//
// Owner 2026-11-28 7:58 AM MST (option A, Grok -> Brain Change 2; reverses that morning's option B): Cursor (cursor,
// cursor-vscode) and opencode are NOT light-list clients. On bare /mcp they get the full catalog, exactly like an
// unmatched client, as the Grok 2026-11-27 light-list paste said. Before this, tools/list measured 28,944 bytes for
// Cursor and 28,883 for opencode (/api/v1/mcp/retention connect_to_call, 2026-11-28) against ~232 KB for an unmatched
// client. The bet: a full list lets Cursor and opencode pick the right tool, at the cost of a heavier tools/list.
// Re-read connect_to_call (a new listed_since window) before changing either client again. /mcp/light still serves
// the short list to anyone who asks for it.
//
// Owner 2026-11-30 (option B, Brain client-drop paste of 2026-11-29; reverses option A above FOR CURSOR ONLY):
// cursor and cursor-vscode are back on the light list on bare /mcp (LIGHT_HOST_NAME, kill switch
// DCHUB_LIGHT_FOR_HOSTS). The measured result of option A: since #1840 (merged 2026-11-28 18:36Z) Cursor got the full
// catalog (cursor-vscode tools/list 225,804 B on 2026-11-29) and called in 0 of 60 listed sessions; daily call rate
// 0% on 11-28 and 11-29 against 1.8%-19.6% on 11-23..27. In the 7-day connect_to_call it called in 22 of 244 lean
// sessions and 0 of 43 full ones. opencode stays where Decision E put it (lean only under DCHUB_LEAN_LIST_DEFAULT).
// Still a listing scope: tools/call accepts every tool by name, and the sid-tag carriage across replicas (#1830,
// #1761) keeps a Cursor session lean on the other replica.
export const LIGHT_HOST_UA = /^visual studio code(\s*-\s*insiders)?\//i;
export const LIGHT_HOST_NAME = /^(cursor-vscode|cursor|visual[\s_-]*studio[\s_-]*code(\s*-\s*insiders)?|windsurf-client|windsurf|codeium|cline-vscode|cline)([\s_/.-]|$)/i;

// Owner 2026-11-27 7:38 PM MST (relayed Grok -> Brain "lighter front door"): four more clients get the light list on
// /mcp. Patterns copied from dchub-backend routes/mcp_client_class.py (google_adk, perplexity, mistral, and Windsurf's
// Devin / Cascade agents), matched on the initialize clientInfo name only, never the User-Agent (a generic UA would
// otherwise catch unrelated callers). Same kill switch as the hosts (DCHUB_LIGHT_FOR_HOSTS).
export const LIGHT_AGENT_NAME = /(^|[^a-z])(google[- _]?)?adk([^a-z]|$)|perplexity|mistral|le ?chat|(^|[^a-z])(devin|cascade)([^a-z]|$)/i;

export function isLightHostIdentity({ userAgent, clientName } = {}) {
  const name = String(clientName || '').trim();
  return LIGHT_HOST_UA.test(String(userAgent || '').trim()) || LIGHT_HOST_NAME.test(name) || LIGHT_AGENT_NAME.test(name);
}

// Rollback for every client-aware light list on /mcp at once (owner 2026-11-27): DCHUB_MCP_LIGHT_LIST_DISABLE=1 serves
// the full catalog to every client again. /mcp/light, /mcp/grok and the packs are explicit paths and are not affected.
export function lightListDisabled(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env.DCHUB_MCP_LIGHT_LIST_DISABLE) || '').trim());
}

// ── The lean list by default (owner Decision E, 2026-11-28 8:53 PM America/Phoenix) ───────────────────────────────
// retention.connect_to_call, 7 days to 2026-11-28: opencode 9,535 connects (869 deduped), 0 called, tools/list p50
// 232 KB; GitHub Copilot (VS Code) 57 connects, 1 called, 232 KB. Clean installs the same evening: opencode 1.19.6
// (clientInfo "opencode") was the only one of four tested clients served the full list. These two get the light list
// on bare /mcp by default. Cursor is on the light list again (option B, 2026-11-30, above); Grok keeps the full catalog, which it calls on.
// Matched strings:
//   opencode:                 clientInfo "opencode" or UA "opencode/<v>"
//   GitHub Copilot (VS Code): clientInfo "github-copilot" (never "github-copilot-developer" or "-cli", the Copilot
//                             CLI, which is already light) or "vscode agent host" (dchub-backend mcp_client_class row)
// Unnamed clients (no client named by clientInfo or UA) get the light list by default as well: see
// leanDefaultForUnnamed below and server.mjs _pathPack. Flag for both: DCHUB_LEAN_LIST_DEFAULT, default OFF (owner
// 2026-11-28 "merge all, flags off"); on only when set to 1/true/yes/on. ?catalog=full and X-DCHUB-Catalog: full still serve the full catalog to anyone.
export const LEAN_DEFAULT_UA = /(?:^|[\s(/])opencode\//i;
export const LEAN_DEFAULT_NAME = /^(opencode|github[\s_-]*copilot(?![\s_-]*(developer|cli))|vscode[\s_-]*agent[\s_-]*host)([\s_/.-]|$)/i;
// 2026-11-30 (GitHub Copilot in VS Code: 85 full / 10 lean / 37 unrecorded connects, Grok 7-day). The other names VS
// Code builds and Copilot-in-VS-Code send that no rule above matched, so they got the full catalog. Same flag
// (DCHUB_LEAN_LIST_DEFAULT) and the same kill switches as the names above. "Visual Studio Code" and "- Insiders" (any
// case, any version suffix) are LIGHT_HOST_NAME already; this adds:
//   clientInfo  vscode / VSCode / vs-code (alone, or followed by a separator: "vscode-copilot", "vscode/1.106.0"),
//               "Code - OSS" / code-oss (VS Code OSS builds' nameLong), VSCodium,
//               and every name the platform classifier tags 'copilot' (server.mjs _KNOWN_PLATFORM_FROM_NAME: the name
//               contains "copilot" and none of the words it checks first), e.g. copilot, GitHub.copilot-chat,
//               GitHubCopilotChat, Copilot Studio, JetBrains-IC-copilot-intellij, Xcode-copilot-xcode. Never
//               cursor-vscode (VS Code names are anchored at the start; Cursor is matched by LIGHT_HOST_NAME instead).
//   User-Agent  "<nameLong>/<version>" for those builds (vscode/, Code - OSS/, VSCodium/, "Visual Studio Code - <any
//               quality>/", e.g. Exploration), vscode-agent-host/<v> (VS Code's agent host, "-insider" too), and
//               GitHubCopilotChat/<v>.
//   Platform    server.mjs _pathPack also serves the lean list to a bare-/mcp request whose classified platform is
//               'copilot' or 'vscode-agent-host' (leanDefaultForPlatform below): that covers a stateless call with no
//               clientInfo (the UA or X-MCP-Client names Copilot) and a session whose name was lost across replicas.
//               Exact raw names are unmeasured (no read of mcp_sessions.client_name); the [MCP] init log line now
//               carries name, version and UA product so the next read has them.
export const VSCODE_LEAN_NAME = /^(vs[\s_-]?code|code[\s_]*-?[\s_]*oss|vscodium)([\s_/.-]|$)/i;
// Same precedence as _KNOWN_PLATFORM_FROM_NAME: a name with an earlier platform word is that platform, not Copilot.
export const COPILOT_LEAN_NAME = /^(?!.*(claude|chatgpt|openai|cursor|cline|continue|windsurf)).*copilot/i;
export const VSCODE_LEAN_UA = /^(vscode|code - oss|vscodium|visual studio code\s*-\s*[a-z]+|vscode-agent-host(-insiders?)?|githubcopilotchat)\//i;
export const LEAN_PLATFORMS = Object.freeze(new Set(['copilot', 'vscode-agent-host']));
export function leanListDefaultOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env.DCHUB_LEAN_LIST_DEFAULT) || '').trim());
}
export function isLeanDefaultIdentity({ userAgent, clientName } = {}) {
  const ua = String(userAgent || '').trim(), name = String(clientName || '').trim();
  return LEAN_DEFAULT_UA.test(ua) || LEAN_DEFAULT_NAME.test(name) || VSCODE_LEAN_UA.test(ua) || VSCODE_LEAN_NAME.test(name)
    || COPILOT_LEAN_NAME.test(name);
}
// The platform rule (see above): bare /mcp, flag on, no full-catalog ask, light lists not rolled back.
export function leanDefaultForPlatform({ path, platform, fullCatalog = false, env = process.env } = {}) {
  try {
    return (path === '/mcp' || registryLeanPath(path, env)) && !fullCatalog && LEAN_PLATFORMS.has(String(platform || '').trim().toLowerCase())
      && !lightListDisabled(env) && leanListDefaultOn(env);
  } catch (_) { return false; }
}
// An unnamed client on bare /mcp (the platform classifier answers 'mcp-generic-client' or 'mcp') gets the light list
// by default, unless it asked for the full catalog, the light lists are rolled back, or the generic light-list test
// (DCHUB_GENERIC_LIGHT_LIST, lib/generic-light-list.mjs) is on: while that test runs, its arms decide.
// Directory crawlers and web bots are unnamed too, but the tool count they crawl is what their listings publish, so
// they keep the full catalog (test/light-profile.test.mjs DIRECTORY_UAS pins the strings).
export const DIRECTORY_CRAWLER_UA = /smithery|glama|muse ?directory|pulsemcp|mcp\.so|mcp[\s_-]*registry|mcpservers|bot\/|crawler|spider|\(\+https?:|; \+https?:/i;
export function isDirectoryCrawlerUa(userAgent) {
  return DIRECTORY_CRAWLER_UA.test(String(userAgent || ''));
}
// Owner 2026-11-30 (lean-off for unnamed clients, shipped 2026-12-01 with the growth-stall fixes): an unnamed client
// gets the FULL catalog by default again; this reverses the unnamed part of mcp#1864. The named lean lists (claude-code,
// opencode, Codex, VS Code / Copilot, Cursor) are untouched. DCHUB_LEAN_UNNAMED=1 brings the unnamed lean list back.
export function leanUnnamedOn(env = process.env) {
  return /^(1|on|true|yes)$/i.test(String((env && env.DCHUB_LEAN_UNNAMED) || '').trim());
}
export function leanDefaultForUnnamed({ path, unnamed, userAgent = '', fullCatalog = false, genericTestOn = false, env = process.env } = {}) {
  try {
    return path === '/mcp' && unnamed === true && !fullCatalog && !genericTestOn && !isDirectoryCrawlerUa(userAgent)
      && !lightListDisabled(env) && leanListDefaultOn(env) && leanUnnamedOn(env);
  } catch (_) { return false; }
}

export function lightForHostsOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_LIGHT_FOR_HOSTS) || '').trim());
}

// ── Asking for the full catalog (owner item D2) ─────────────────────────────────────────────────────────────────
// A host that wants every tool listed adds ?catalog=full to the URL (https://dchub.cloud/mcp?catalog=full; it rides
// every request, so a later tools/list keeps it) or sends the header X-DCHUB-Catalog: full. Either one turns the
// client-aware light list off for that request; nothing else changes.
export const FULL_CATALOG_URL = 'https://dchub.cloud/mcp?catalog=full';
export function wantsFullCatalog(req) {
  try {
    const q = req && req.query && req.query.catalog;
    const h = req && req.headers && req.headers['x-dchub-catalog'];
    return [q, h].some((v) => /^full$/i.test(String(Array.isArray(v) ? v[0] : (v || '')).trim()));
  } catch (_) { return false; }
}

// ── The same light list on the client arrival paths (DCHUB_LIGHT_ON_SOURCE_PATHS, default OFF; 2026-11-22) ──────
// /mcp/cursor, /mcp/copilot, /mcp/gemini, /mcp/perplexity and /mcp/mistral (lib/client-paths.mjs, 2026-11-18) serve
// the full catalog to every client, so a cursor-vscode client there got 98 tools (~222 KB, outputSchema on each)
// while the same client on /mcp got the 11-tool light list. With the flag on, those paths apply the SAME identity
// rules as /mcp: a client already slimmed on /mcp is slimmed there too, every other client keeps the full catalog,
// and ?catalog=full / X-DCHUB-Catalog: full still opt out. No name is added to the light rules here.
export const LIGHT_SOURCE_PATHS = Object.freeze(new Set(CLIENT_PATHS.keys()));
export function lightOnSourcePathsOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env.DCHUB_LIGHT_ON_SOURCE_PATHS) || '').trim());
}
export function lightEligiblePath(path, env = process.env) {
  return path === '/mcp' || (LIGHT_SOURCE_PATHS.has(path) && lightOnSourcePathsOn(env)) || registryLeanPath(path, env);
}

// ── The named lean rules on the official MCP registry URLs (DCHUB_LEAN_ON_REGISTRY_PATHS, default OFF; 2026-12-02) ──
// VS Code's MCP gallery installs the registry's remotes[0].url, /mcp/registry (and the deprecated entry's
// /mcp/officialregistry), not bare /mcp. Measured on mcp_sessions 2026-11-29 22:37Z to 2026-12-02: 13 vscode-agent-host
// sessions (4 agents) arrived there and got the 234,606-byte full catalog, while the same client on /mcp got the
// 29 KB lean list. With the flag on, those two paths apply the NAMED identity and platform rules of /mcp only; an
// unnamed client (registry monitors, directory crawlers) keeps the full catalog, and ?catalog=full still opts out.
export const REGISTRY_LEAN_PATHS = Object.freeze(new Set(['/mcp/registry', '/mcp/officialregistry']));
export function leanOnRegistryPathsOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env.DCHUB_LEAN_ON_REGISTRY_PATHS) || '').trim());
}
export function registryLeanPath(path, env = process.env) {
  return REGISTRY_LEAN_PATHS.has(path) && leanOnRegistryPathsOn(env);
}

// ── Owner 2026-12-09 5:40 PM MST (Grok -> Brain "Jonathan's decisions" item 2) ─────────────────────────────────
// "Give the 12-tool light list only to clients with tool limits (Cursor). All other named clients, including Claude
// Code, get the full 99 on /mcp." With DCHUB_LIGHT_TOOL_LIMITED_ONLY on (the default; 0/false/no/off turns it off and
// restores every rule above), the only client-aware light list on a light-eligible path is Cursor (server.mjs _pathPack): clientInfo
// "cursor" / "cursor-vscode" (any version suffix) or a User-Agent that starts "Cursor/". Coding CLIs (Claude Code,
// Codex, Copilot CLI, Gemini CLI, WorkBuddy, Clono), VS Code / Copilot, Windsurf, Cline, opencode, the named agents and
// the platform and unnamed lean rules all get the full catalog. /mcp/light still serves the light list to anyone.
export const TOOL_LIMITED_NAME = /^(cursor-vscode|cursor)([\s_/.-]|$)/i;
export const TOOL_LIMITED_UA = /^cursor\//i;
export function lightToolLimitedOnlyOn(env = process.env) {
  return !/^(0|false|no|off)$/i.test(String((env && env.DCHUB_LIGHT_TOOL_LIMITED_ONLY) || '').trim());
}
export function isToolLimitedIdentity({ userAgent, clientName } = {}) {
  return TOOL_LIMITED_NAME.test(String(clientName || '').trim()) || TOOL_LIMITED_UA.test(String(userAgent || '').trim());
}
// The rule server.mjs _pathPack applies while the owner rule is on. The identity rules below (lightForRequest and the
// lean defaults) still say which class a client is; they no longer choose the list on their own.
export function toolLimitedLightForRequest({ path, userAgent, clientName, fullCatalog = false, env = process.env } = {}) {
  try {
    return lightEligiblePath(path, env) && !fullCatalog && !lightListDisabled(env) && lightForHostsOn(env)
      && isToolLimitedIdentity({ userAgent, clientName });
  } catch (_) { return false; }
}

// True when this request should get the light list: bare /mcp (or a client arrival path, flag above), no
// full-catalog ask, and a coding-CLI identity (DCHUB_LIGHT_FOR_CLI) or a multi-server IDE host (DCHUB_LIGHT_FOR_HOSTS).
export function lightForRequest({ path, userAgent, clientName, fullCatalog = false, env = process.env } = {}) {
  try {
    if (!lightEligiblePath(path, env) || fullCatalog || lightListDisabled(env)) return false;
    return (lightForCliOn(env) && isLightCliIdentity({ userAgent, clientName }))
      || (lightForHostsOn(env) && isLightHostIdentity({ userAgent, clientName }))
      || (leanListDefaultOn(env) && isLeanDefaultIdentity({ userAgent, clientName }));
  } catch (_) { return false; }
}

// Project a finished canonical ListToolsResult onto the light list. Tool objects are copied: only description and
// outputSchema change.
export function lightToolsList(result, descriptions = LIGHT_DESCRIPTIONS, names = LIGHT_TOOLS) {
  const have = new Map((result?.tools || []).map((t) => [t.name, t]));
  const tools = [];
  const missing = [];
  for (const n of (Array.isArray(names) ? names : LIGHT_TOOLS)) {
    const t = have.get(n);
    if (!t) { missing.push(n); continue; }
    const out = { ...t };
    delete out.outputSchema;
    const own = descriptions[n];
    if (n === 'execute_plan') {
      out.description = compactDescription(own || stripPlanSuffix(t.description), LIGHT_DESCRIPTION_MAX + 150);
    } else {
      const suffix = ' ' + PLAN_SUFFIX;
      out.description = compactDescription(stripPlanSuffix(own || t.description), LIGHT_DESCRIPTION_MAX - suffix.length) + suffix;
    }
    tools.push(out);
  }
  if (missing.length) {
    console.error(`[light] LIGHT_TOOLS names ${missing.length} tool(s) absent from the catalog, serving short: ${missing.join(', ')}`);
  }
  return result?._meta ? { tools, _meta: result._meta } : { tools };
}
