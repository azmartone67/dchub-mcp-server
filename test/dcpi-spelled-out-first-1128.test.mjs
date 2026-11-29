// Adoption fixes 2026-11-28 (owner-approved, items 3 and 4): every tool description that says "DCPI"
// says "Data Center Power Index" first, on every profile that serves descriptions and in the committed
// catalogs (toolspec.json, mcp-server.json, integrations/packs/*.json). Later mentions stay "DCPI".
//
// The reviewed directory profiles (/mcp/chatgpt and its OAuth twin, /mcp/claude, /mcp/muse) are frozen,
// so they are NOT held to the rule: their served instructions and tool listings must stay byte for byte
// what origin/main served when this change was made (the second describe block pins them by hash).
// Regenerate those hashes only on purpose, after the review closes, and say so in the PR.
// Hard-gate qualified: loopback only, no disk writes.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

// Another worker owns these three descriptions (flag-gated keyless rewrites that ship with adoption
// fix 1, the publish-parity answer-first tier; see the 2026-11-28 adoption plan §2.3). Remove a name
// here when that PR lands its spelled-out text.
const EXEMPT = new Set(['get_grid_intelligence', 'get_interconnection_queue', 'get_energy_prices']);

// True when the first "DCPI" in the text comes before any "Data Center Power Index".
export function dcpiBeforeSpelledOut(text) {
  const s = String(text == null ? '' : text);
  const i = s.indexOf('DCPI');
  if (i < 0) return false;
  const j = s.indexOf('Data Center Power Index');
  return j < 0 || j > i;
}

const offenders = (tools) => (tools || [])
  .filter((t) => t && !EXEMPT.has(t.name) && dcpiBeforeSpelledOut(t.description))
  .map((t) => t.name);

const FROZEN = ['/mcp/chatgpt', '/mcp/chatgpt/oauth', '/mcp/claude', '/mcp/muse'];
// sha256 of JSON.stringify({instructions, tools: [{name, title, description, annotations}]}) served on
// origin/main 7c9058f1 (2026-11-28), stub backend, no client user agent.
// /mcp/claude and /mcp/muse re-pinned 2026-11-29 at 367ea479 (#1847, owner-chosen: report_finding and
// request_enhancement say readOnlyHint false + destructiveHint true on /mcp/claude). #1847 merged at
// 03:55Z, before this file landed in #1848 at 04:20Z, so the d181793b136b1480 pin was taken before it.
// Measured: 964cd31 (before #1847) serves d181793b136b1480; 367ea479 and 74725b1~1 serve 3aa3cf1a9b72e016.
const FROZEN_SHA256 = {
  '/mcp/chatgpt': '047f965335e0496b',
  '/mcp/chatgpt/oauth': '047f965335e0496b',
  '/mcp/claude': '3aa3cf1a9b72e016',
  '/mcp/muse': '3aa3cf1a9b72e016',
};

let S, httpServer, stub, PORT, prevBase;
let PATHS = [];

async function rpc(path, method, params, ua) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (ua) headers['user-agent'] = ua;
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const raw = await res.text();
  const body = raw.includes('data: ')
    ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
  try { return JSON.parse(body).result; } catch (_) { return undefined; }
}
async function served(path, ua) {
  const init = await rpc(path, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '1' } }, ua);
  const list = await rpc(path, 'tools/list', {}, ua);
  return { instructions: init && init.instructions, tools: (list && list.tools) || [] };
}

beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer((req, res) => { req.resume(); req.on('end', () => { res.setHeader('content-type', 'application/json'); res.end('{}'); }); });
    stub.listen(0, '127.0.0.1', resolve);
  });
  prevBase = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  S = await import('../server.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
  PATHS = [...new Set(S.MCP_PATHS.filter((p) => typeof p === 'string'))];
}, 60_000);

afterAll(async () => {
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prevBase;
});

describe('the predicate', () => {
  it('flags a bare first DCPI and passes a spelled-out first mention', () => {
    expect(dcpiBeforeSpelledOut('Returns the DCPI verdict.')).toBe(true);
    expect(dcpiBeforeSpelledOut('DCPI first, then the Data Center Power Index.')).toBe(true);
    expect(dcpiBeforeSpelledOut('Returns the Data Center Power Index (DCPI) verdict; DCPI bands too.')).toBe(false);
    expect(dcpiBeforeSpelledOut('No index named here.')).toBe(false);
    expect(offenders([{ name: 'x', description: 'a DCPI score' }, { name: 'get_energy_prices', description: 'DCPI' }])).toEqual(['x']);
  });
});

describe('every served description spells out the Data Center Power Index before "DCPI"', () => {
  it('reads every served path (not an empty list)', () => {
    expect(PATHS).toContain('/mcp');
    expect(PATHS.length).toBeGreaterThan(20);
    for (const p of FROZEN) expect(PATHS, p).toContain(p);
  });

  it('every non-frozen path, keyless and with a Claude or Cursor user agent (lean lists)', async () => {
    const bad = [];
    let scanned = 0;
    for (const p of PATHS.filter((x) => !FROZEN.includes(x))) {
      for (const ua of [undefined, 'claude-code/2.0', 'Cursor/1.0']) {
        const { tools } = await served(p, ua);
        scanned += tools.filter((t) => String(t.description || '').includes('DCPI')).length;
        for (const n of offenders(tools)) bad.push(`${p} ua=${ua || 'none'} ${n}`);
      }
    }
    // Guard against a vacuous pass: /mcp alone serves more than twenty descriptions that say DCPI.
    expect(scanned).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });

  it('/mcp serves the spelled-out form on the tools this change touched', async () => {
    const { tools } = await served('/mcp');
    const by = Object.fromEntries(tools.map((t) => [t.name, t.description]));
    for (const n of ['get_market_dcpi_rank', 'rank_markets', 'site_selection_canvas', 'summarize_for_citation', 'get_changes']) {
      expect(by[n], n).toContain('Data Center Power Index (DCPI)');
    }
  });

  it('toolspec.json, mcp-server.json and every integrations/packs listing', () => {
    const read = (f) => JSON.parse(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
    const toolspec = read('toolspec.json');
    expect(offenders(Array.isArray(toolspec) ? toolspec : toolspec.tools)).toEqual([]);
    expect(offenders(read('mcp-server.json').tools)).toEqual([]);
    const dir = new URL('../integrations/packs/', import.meta.url);
    const packs = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(packs.length).toBeGreaterThan(5);
    for (const f of packs) {
      const j = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
      expect(offenders(j.tools), f).toEqual([]);
    }
  });
});

describe('the frozen directory profiles serve exactly what they served before this change', () => {
  it.each(FROZEN)('%s: instructions and tool listing are unchanged', async (p) => {
    const { instructions, tools } = await served(p);
    expect(tools.length, p).toBeGreaterThan(30);
    const shaped = tools.map((t) => ({ name: t.name, title: t.title ?? null, description: t.description, annotations: t.annotations ?? null }));
    const h = createHash('sha256').update(JSON.stringify({ instructions, tools: shaped })).digest('hex').slice(0, 16);
    expect(h, `${p} changed: a frozen profile's served text moved`).toBe(FROZEN_SHA256[p]);
  });
});
