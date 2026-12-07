#!/usr/bin/env node
// =============================================================================
// agentforge-sync — keep DC Hub's AgentForge listing equal to what we serve.
// -----------------------------------------------------------------------------
// WHY (2026-10-23). AgentForge (agentforge.community, the EU MCP marketplace)
// imports ~23,000 servers from Glama and the awesome lists, and DC Hub is not
// one of them: discover?q=dchub returned 0 on 2026-10-23. Unlike most
// directories it has a publish API (POST /api/v1/servers, PUT
// /api/v1/servers/{id}, X-API-Key), so it can be kept current with no person
// in the loop, the way smithery-freshness keeps Smithery.
//
// ONE SOURCE, never a second copy:
//   canonical/listing-copy.json   name, short and long description (owner copy)
//   live https://dchub.cloud/mcp  initialize: the server version
//                                 tools/list: every tool name, description, schema
//
// WHAT IT DOES
//   1. builds the listing from those two reads
//   2. finds our listing: AGENTFORGE_SERVER_ID if set, else GET /agents/me with
//      the key, else a public discover search matched on endpoint_url
//   3. no listing -> POST; listing differs -> PUT; same -> nothing
//   4. re-reads the public listing and fails unless it now matches
//
// TOOLS ARE SET ONCE (2026-11-15). AgentForge takes `tools` only on POST
// /servers; its docs (GET /api/v1/docs) give PUT no body, and every PUT since
// the 2026-10-24 POST left the tool list as it was. When the live server went
// from 94 to 96 tools (2026-11-12) every run PUT, read back 94 and failed, a
// red no run could clear. So a tool-list difference is reported as a warning
// with the owner step (delete the listing and let this job POST it again, or
// ask AgentForge to re-read the tools); only drift a PUT can write fails the job.
// The delete-and-POST is this job's `recreate` dispatch input
// (AGENTFORGE_RECREATE=1): it runs only when the tool list is stale, and the
// new listing id it prints must replace the repo variable AGENTFORGE_SERVER_ID,
// or the next run reads the deleted id as "not listed" and POSTs a second copy.
//
// PRICING IS NEVER SENT (2026-12-04). Sending pricing_model 'freemium' made the
// page say "Free Tier 100 calls" and "paid plans start at €0/month". The body now
// carries no pricing_model, free_tier_calls or price_monthly, so a run cannot
// restore that text. AgentForge keeps its stored (or default) values when a field
// is left out, so stored pricing is compared but only reported as a warning: a
// PUT cannot clear it, the owner does that on the AgentForge dashboard.
//
// SAFE BY DEFAULT: without AGENTFORGE_API_KEY it is a dry run. It prints the
// body it would send and what the public listing says, and writes nothing.
// The key is a dashboard user key (af_<64 hex>), created by the owner and
// stored as the repo secret AGENTFORGE_API_KEY; nothing here mints one.
//
//   node scripts/agentforge-sync.mjs            # dry run unless the key is set
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadListingCopy, copyRuleViolations, MCP_URL } from './listing-copy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AF_API = (process.env.AGENTFORGE_API_BASE || 'https://agentforge.community/api/v1').replace(/\/+$/, '');
const ORIGIN = (process.env.DCHUB_ORIGIN || 'https://dchub.cloud').replace(/\/+$/, '');
// Our own probe: `dchub` + `probe` satisfy server.mjs _INTERNAL_SELF_TAG, so
// this read is never counted as external demand.
export const SELF_TAG = 'dchub-agentforge-sync-probe';
const SELF_UA = `${SELF_TAG}/1.0 (+https://gitlab.com/azmartone671/dchub-mcp-server)`;

export const LISTING_NAME = 'DC Hub: Data Center, Energy & Power Grid Intelligence';
// AgentForge categories (GET /api/v1/docs): "data" is the form's Data & Analytics.
export const CATEGORY = 'data';
export const TAGS = ['data-center', 'datacenter', 'colocation', 'site-selection', 'power-grid', 'energy', 'electricity', 'natural-gas', 'interconnection-queue', 'fiber', 'infrastructure', 'gis', 'capacity', 'gas', 'interconnection'];
export const DOCS_URL = 'https://dchub.cloud/developers';
export const SOURCE_URL = 'https://gitlab.com/azmartone671/dchub-mcp-server';
// Read and reported, never sent: see PRICING IS NEVER SENT above.
export const PRICING_FIELDS = ['pricing_model', 'free_tier_calls', 'price_monthly'];

// ── pure helpers (exported for test/agentforge-sync.test.mjs) ──────────────

/** The shared long copy with the key named. Since 2026-12-06 the shared copy already names it, so this is a no-op kept for older copy. */
export const agentforgeLong = (long) => String(long).replace('A key is optional.', 'DCHUB_API_KEY is optional.');

/** The listing we want AgentForge to hold, from the copy file, live tools and live version. */
export function buildListing(copy, tools, version) {
  if (!copy?.short || !copy?.long) throw new Error('listing-copy.json has no short/long');
  if (!Array.isArray(tools) || !tools.length) throw new Error('live tools/list returned no tools');
  if (!/^\d+\.\d+\.\d+/.test(String(version ?? ''))) throw new Error(`live initialize returned no server version (${version})`);
  return {
    name: LISTING_NAME,
    version,
    description: copy.agentforge_short || copy.short,
    long_description: agentforgeLong(copy.long),
    category: CATEGORY,
    endpoint_url: MCP_URL,
    tags: TAGS,
    documentation_url: DOCS_URL,
    source_url: SOURCE_URL,
    tools: tools.map((t) => ({
      name: t.name,
      description: String(t.description || ''),
      input_schema: t.inputSchema || { type: 'object', properties: {} },
    })),
  };
}

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const toolNames = (tools) => (Array.isArray(tools) ? tools : [])
  .map((t) => (typeof t === 'string' ? t : t?.name)).filter(Boolean).sort();

/** What differs between the public listing and the one we want. [] = in sync. */
export function listingDrift(remote, want) {
  if (!remote) return ['not listed'];
  const out = [];
  if (norm(remote.endpoint_url) !== want.endpoint_url) out.push(`endpoint ${remote.endpoint_url || 'none'} (want ${want.endpoint_url})`);
  if (norm(remote.description) !== norm(want.description)) out.push('short description differs from listing-copy.json');
  if (remote.long_description != null && norm(remote.long_description) !== norm(want.long_description)) {
    out.push('long description differs from listing-copy.json');
  }
  // Tags are searched on AgentForge, so a tag-only change must count as drift. Without this the
  // 2026-10-29 TAGS change (#1208) read "drift: none" and was never written. If the API does not
  // return tags we cannot compare, so say nothing rather than rewrite on every run.
  if (Array.isArray(remote.tags) && Array.isArray(want.tags)) {
    const tagSet = (a) => [...new Set(a.map((t) => norm(t).toLowerCase()))].sort().join(',');
    if (tagSet(remote.tags) !== tagSet(want.tags)) out.push('tags differ from TAGS in agentforge-sync.mjs');
  }
  // A field the API does not return cannot be compared; one it returns empty is drift.
  for (const k of ['version', 'source_url']) {
    if (remote[k] !== undefined && norm(remote[k]) !== norm(want[k])) out.push(`${k} ${remote[k] || 'none'} (want ${want[k]})`);
  }
  const priced = PRICING_FIELDS.filter((k) => remote[k] != null && remote[k] !== '');
  if (priced.length) out.push(`pricing stored: ${priced.map((k) => `${k} ${remote[k]}`).join(', ')} (we send none)`);
  const have = toolNames(remote.tools);
  const wantNames = toolNames(want.tools);
  if (have.length || Number.isInteger(remote.total_tools)) {
    const missing = wantNames.filter((n) => !have.includes(n));
    const extra = have.filter((n) => !wantNames.includes(n));
    if (have.length && (missing.length || extra.length)) {
      out.push(`tools: ${have.length} listed, ${wantNames.length} live`
        + `${missing.length ? `; missing ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` +${missing.length - 5}` : ''}` : ''}`
        + `${extra.length ? `; retired ${extra.slice(0, 5).join(', ')}${extra.length > 5 ? ` +${extra.length - 5}` : ''}` : ''}`);
    } else if (!have.length && remote.total_tools !== wantNames.length) {
      out.push(`total_tools ${remote.total_tools} (live ${wantNames.length})`);
    }
  } else {
    out.push('lists no tools');
  }
  return out;
}

/** Drift a PUT cannot write: AgentForge sets tools only on POST. */
export const isToolDrift = (line) => /^(tools: |total_tools |lists no tools$)/.test(String(line));

/** Drift in pricing we never send: AgentForge's stored or default values. */
export const isPricingDrift = (line) => String(line).startsWith('pricing stored: ');

/** Drift a PUT of our body can clear. Only this fails a run after a PUT. */
export const isPutDrift = (line) => !isToolDrift(line) && !isPricingDrift(line);

/** Our listing among discover results: same endpoint, never a name guess. */
export function pickOurs(servers) {
  return (Array.isArray(servers) ? servers : []).find((s) => norm(s?.endpoint_url).replace(/\/+$/, '') === MCP_URL) || null;
}

/** POST, PUT, recreate (DELETE then POST) or nothing. The key is required for any write. */
export function planWrite({ remote, drift, hasKey, recreate = false, allowPost = true }) {
  if (!drift.length) return { action: 'none', why: 'AgentForge listing matches the live server and listing-copy.json' };
  // 2026-12-06: a run whose lookup missed our listing POSTed a duplicate public
  // listing. A POST now needs AGENTFORGE_ALLOW_POST=1, set by a person who has
  // checked that no listing exists.
  if (!remote?.id && hasKey && !allowPost) {
    return { action: 'refused', why: 'our listing was not found, and a POST needs AGENTFORGE_ALLOW_POST=1 (it would make a second listing if the read just failed)' };
  }
  if (recreate && remote?.id && hasKey && drift.some(isToolDrift)) {
    return { action: 'recreate', why: `delete ${remote.id} and POST it again: ${drift.join('; ')}` };
  }
  const writable = remote?.id ? drift.filter(isPutDrift) : drift;
  if (!writable.length) return { action: 'none', why: 'only the tool list or stored pricing differs, and a PUT does not change those' };
  if (!hasKey) return { action: 'dry-run', why: `would ${remote ? 'PUT' : 'POST'}: ${writable.join('; ')}. AGENTFORGE_API_KEY is not set` };
  return remote?.id
    ? { action: 'put', why: writable.join('; ') }
    : { action: 'post', why: drift.join('; ') };
}

/** AgentForge wraps bodies as {success, data, error}; some routes answer bare. */
export function unwrap(json) {
  if (json && typeof json === 'object' && 'success' in json && 'data' in json) return json.data;
  return json;
}

// ── network ────────────────────────────────────────────────────────────────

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

async function liveServer() {
  const url = `${ORIGIN}/mcp`;
  const hdrs = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': SELF_UA, 'x-mcp-platform': SELF_TAG };
  const init = await fetch(url, { method: 'POST', headers: hdrs, signal: AbortSignal.timeout(30000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: SELF_TAG, version: '1' } } }) });
  const version = lastJsonFrame(await init.text())?.result?.serverInfo?.version;
  const sid = init.headers.get('mcp-session-id');
  const h2 = sid ? { ...hdrs, 'mcp-session-id': sid } : hdrs;
  await fetch(url, { method: 'POST', headers: h2, signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }).then((r) => r.text()).catch(() => {});
  const tl = await fetch(url, { method: 'POST', headers: h2, signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
  const tools = lastJsonFrame(await tl.text())?.result?.tools;
  if (!Array.isArray(tools) || !tools.length) throw new Error(`live tools/list returned no tools (HTTP ${tl.status})`);
  return { tools, version };
}

async function af(method, pathname, { key, body } = {}) {
  const headers = { Accept: 'application/json', 'User-Agent': SELF_UA };
  if (key) headers['X-API-Key'] = key;
  if (body) headers['Content-Type'] = 'application/json';
  try {
    const r = await fetch(`${AF_API}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(45000) });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { ok: r.ok, status: r.status, json, text: text.slice(0, 400) };
  } catch (e) {
    return { ok: false, status: 0, json: null, text: String(e?.message || e) };
  }
}

/** The public view of one listing, with its tools. */
async function readPublic(idOrSlug) {
  const s = await af('GET', `/server/${encodeURIComponent(idOrSlug)}`);
  if (!s.ok) return null;
  const server = unwrap(s.json);
  const srv = server?.server || server;
  if (!srv || typeof srv !== 'object') return null;
  if (!Array.isArray(srv.tools) || !srv.tools.length) {
    const t = await af('GET', `/server/${encodeURIComponent(idOrSlug)}/tools`);
    const tools = unwrap(t.json);
    if (t.ok) srv.tools = Array.isArray(tools) ? tools : (tools?.tools || srv.tools);
  }
  return srv;
}

async function findOurs(key) {
  const pinned = (process.env.AGENTFORGE_SERVER_ID || '').trim();
  if (pinned) return { remote: await readPublic(pinned), via: 'AGENTFORGE_SERVER_ID' };
  if (key) {
    const me = await af('GET', '/agents/me', { key });
    const d = unwrap(me.json);
    const mine = pickOurs(d?.servers || d?.published_servers || []);
    if (mine) return { remote: await readPublic(mine.id || mine.slug), via: '/agents/me' };
  }
  for (const q of ['DC Hub', 'dchub']) {
    const r = await af('GET', `/discover?q=${encodeURIComponent(q)}&limit=50`);
    const hit = pickOurs(unwrap(r.json)?.servers);
    if (hit) return { remote: await readPublic(hit.id || hit.slug), via: `discover?q=${q}` };
  }
  return { remote: null, via: 'not found' };
}

// ── main ───────────────────────────────────────────────────────────────────

function summary(lines) {
  const text = `${lines.join('\n')}\n`;
  process.stdout.write(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

async function main() {
  const key = (process.env.AGENTFORGE_API_KEY || '').trim();
  const copy = loadListingCopy(ROOT);
  const bad = copy ? [...copyRuleViolations(copy.short), ...copyRuleViolations(copy.long)] : ['listing-copy.json unreadable'];
  if (bad.length) throw new Error(`listing copy breaks the copy rules, refusing to publish: ${bad.join('; ')}`);
  const live = await liveServer();
  const want = buildListing(copy, live.tools, live.version);
  const { remote, via } = await findOurs(key);
  const drift = listingDrift(remote, want);
  const plan = planWrite({ remote, drift, hasKey: !!key, recreate: process.env.AGENTFORGE_RECREATE === '1',
    allowPost: process.env.AGENTFORGE_ALLOW_POST === '1' });
  const out = ['## AgentForge listing', '',
    `- live: ${want.version}, ${want.tools.length} tools at ${want.endpoint_url}`,
    `- listing: ${remote ? `${remote.slug || remote.id} (found via ${via})` : 'none'}`,
    `- drift: ${drift.length ? drift.join('; ') : 'none'}`,
    `- action: **${plan.action}**. ${plan.why}`];
  const warnUnwritable = (listing) => {
    const priced = listing ? listingDrift(listing, want).filter(isPricingDrift) : [];
    if (priced.length) {
      const msg = `AgentForge shows its own pricing text (${priced.join('; ')}). This job never sends pricing; fix it on the AgentForge dashboard`;
      out.push(`- pricing: ${msg}`);
      if (process.env.GITHUB_ACTIONS) console.log(`::warning title=agentforge pricing::${msg}`);
    }
    const t = listing ? listingDrift(listing, want).filter(isToolDrift) : [];
    if (!t.length) return;
    const msg = `AgentForge tool list is stale (${t.join('; ')}). PUT does not update tools; `
      + 'fix: run this workflow with recreate=true, then set the repo variable AGENTFORGE_SERVER_ID to the new listing id';
    out.push(`- tools: ${msg}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::warning title=agentforge tools::${msg}`);
  };

  if (plan.action === 'refused') { summary(out); process.exitCode = 1; return; }
  if (plan.action === 'dry-run' || plan.action === 'none') {
    warnUnwritable(remote);
    if (plan.action === 'dry-run' && process.env.AGENTFORGE_PRINT_BODY === '1') {
      out.push('', '```json', JSON.stringify({ ...want, tools: `${want.tools.length} tools` }, null, 2), '```');
    }
    summary(out);
    return;
  }

  if (plan.action === 'recreate') {
    const del = await af('DELETE', `/servers/${encodeURIComponent(remote.id)}`, { key });
    out.push(`- DELETE ${remote.id}: HTTP ${del.status}${del.ok ? '' : ` ${del.text}`}`);
    if (!del.ok) { summary(out); process.exitCode = 1; return; }
  }
  const posting = plan.action === 'post' || plan.action === 'recreate';
  const res = posting
    ? await af('POST', '/servers', { key, body: want })
    : await af('PUT', `/servers/${encodeURIComponent(remote.id)}`, { key, body: want });
  out.push(`- ${posting ? 'POST' : 'PUT'}: HTTP ${res.status}${res.ok ? '' : ` ${res.text}`}`);
  if (!res.ok) { summary(out); process.exitCode = 1; return; }
  const written = unwrap(res.json);
  const id = written?.id || written?.server?.id || written?.slug || (posting ? null : remote?.id);
  if (id) out.push(`- listing id: \`${id}\` (pin it as the repo variable AGENTFORGE_SERVER_ID)`);

  // Read back from the public side: a 200 on the write is not a listing.
  const after = id ? await readPublic(id) : (await findOurs(key)).remote;
  // A POST sets tools, so after one tool drift counts too. Stored pricing never does: we send none.
  const left = listingDrift(after, want).filter((d) => isPutDrift(d) || (posting && isToolDrift(d)));
  out.push(`- read-back: ${left.length ? `STILL DIFFERENT: ${left.join('; ')}` : 'public listing matches'}`);
  warnUnwritable(after);
  summary(out);
  if (left.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`agentforge-sync failed: ${e?.stack || e}`);
    process.exit(1);
  });
}
