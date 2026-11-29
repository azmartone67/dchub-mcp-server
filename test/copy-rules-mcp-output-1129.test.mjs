// Copy rules on what /mcp serves (owner 2026-11-28, Block 5 item 4): no "free" as a pricing word, no price ("$" with
// a per-call / month / year amount), no "trial", no plan used as a tier name, and "Data Center Power Index (DCPI)"
// before any bare "DCPI" in the server instructions. Read across the initialize instructions and every tools/list
// description and input schema (lean and full catalogs, keyless and with Claude / Cursor user agents), and the agent
// hint a preview envelope carries.
//
// Allowed: "free text", "free up", "free-form"; "$1B+" style deal sizes (data, not a price); the instruction "do not
// quote prices, plan names or access limits". The frozen directory profiles (/mcp/chatgpt, /mcp/claude, /mcp/muse) are
// not read here: test/dcpi-spelled-out-first-1128.test.mjs pins them byte for byte. Gating is not touched.
// Hard-gate qualified: loopback only, no disk writes.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { buildAgentHints, RETRY_HINT, RETRY_HINT_LEGACY } from '../lib/paywall-contract.mjs';

export const RULES = Object.freeze({
  free: /\bfree\b(?![ -](?:text|up|form)\b)/i,
  price: /\$\s?\d[\d,.]*\s*(?:\/|per\s+|a\s+)\s*(?:call|calls|mo|month|year|yr|seat|user|query|request)\b/i,
  trial: /\btrials?\b/i,
  plan_tier: /\b(?:paid|pro|developer|starter|enterprise|team|founding|business)[- ]plans?\b/i,
});
export function violations(text) {
  const s = String(text == null ? '' : text);
  return Object.entries(RULES).filter(([, re]) => re.test(s)).map(([k]) => k);
}
const dcpiBare = (s) => { const i = s.indexOf('DCPI'); const j = s.indexOf('Data Center Power Index'); return i >= 0 && (j < 0 || j > i); };

let S, httpServer, stub, PORT, prevBase;
async function rpc(path, method, params, ua) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (ua) headers['user-agent'] = ua;
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const raw = await res.text();
  const body = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
  try { return JSON.parse(body).result; } catch (_) { return undefined; }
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
}, 60_000);
afterAll(async () => {
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prevBase;
});

describe('the rules', () => {
  it('flag pricing words and pass the allowed uses', () => {
    for (const bad of ['a free preview', 'Free answers today', '$49/mo', '$0.05 per call', 'start a trial', 'the Pro plan', 'a paid plan'])
      expect(violations(bad), bad).not.toEqual([]);
    for (const ok of ['a free text search', 'free up a slot', 'free-form notes', 'deals of $1B+', 'do not quote prices, plan names or access limits',
      'execute_plan returns the plan', 'Data Center Power Index (DCPI)'])
      expect(violations(ok), ok).toEqual([]);
  });
});

describe('/mcp serves no pricing words', () => {
  it('initialize instructions and every tools/list description and schema, lean and full', async () => {
    const bad = [];
    let scanned = 0;
    for (const path of ['/mcp', '/mcp?catalog=full']) {
      for (const ua of [undefined, 'claude-code/2.0', 'Cursor/1.0']) {
        const init = await rpc(path, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'probe', version: '1' } }, ua);
        const ins = String((init && init.instructions) || '');
        expect(ins.length, 'instructions').toBeGreaterThan(200);
        for (const v of violations(ins)) bad.push(`${path} ua=${ua || 'none'} initialize ${v}`);
        if (dcpiBare(ins)) bad.push(`${path} ua=${ua || 'none'} initialize bare DCPI`);
        const list = await rpc(path, 'tools/list', {}, ua);
        for (const t of (list && list.tools) || []) {
          scanned += 1;
          for (const v of violations(t.description + ' ' + JSON.stringify(t.inputSchema || {}))) bad.push(`${path} ua=${ua || 'none'} ${t.name} ${v}`);
        }
      }
    }
    expect(scanned).toBeGreaterThan(150);   // not a vacuous pass: the full catalog alone lists ~99 tools
    expect(bad).toEqual([]);
  });
});

describe('the preview envelope agent hint', () => {
  it('names no purchase; the frozen ChatGPT seat keeps its origin/main wording', () => {
    for (const offer of ['pack', 'developer']) {
      const h = buildAgentHints({ tool: 'get_grid_intelligence', hosted: false, offer, humanNeeded: true, hasHeadline: true });
      expect(h.summary.startsWith(RETRY_HINT), offer).toBe(true);
      expect(h.summary, offer).not.toMatch(/purchase|\bbuy\b|\bpay\b/i);
      expect(violations(h.summary), offer).toEqual([]);
    }
    const pro = buildAgentHints({ tool: 'get_grid_intelligence', hosted: false, offer: 'pro', humanNeeded: true, hasHeadline: true });
    expect(violations(pro.summary)).toEqual([]);
    const legacy = buildAgentHints({ tool: 'get_grid_intelligence', hosted: false, offer: 'pack', humanNeeded: true, legacyRetry: true });
    expect(legacy.summary.startsWith(RETRY_HINT_LEGACY)).toBe(true);
  });
});

describe('frozen outputs keep the old retry hint', () => {
  it("Grok's G3 arm keeps 'after purchase retry the same call.'; the v2 arm reads the neutral hint", () => {
    expect(S._legacyRetryHint({ platform: 'grok' }, 'grok')).toBe(true);
    expect(S._legacyRetryHint({ platform: 'cursor' }, 'v2')).toBe(false);
    expect(S._legacyRetryHint({ platform: 'claude' }, null)).toBe(false);
  });
});
