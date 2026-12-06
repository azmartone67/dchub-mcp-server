// 2026-12-05 (owner: "fix the search_intelligence and semantic_search double-calling").
// Eval #46 called semantic_search -> search_intelligence -> semantic_search: the first result
// came back low_confidence, and the model tried the twin tool, which reads the same index
// (/api/v1/rag/search) and returned the same records. A low_confidence result now carries
// weak_match_next naming the twin as a dead end and what to do instead.
// Real handlers over HTTP against a stub backend, keyless and keyed.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import net from 'node:net';
import { withWeakMatchNext } from '../lib/result-shaping.mjs';

const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  let o = args[0];
  if (Array.isArray(o)) o = o[0];
  if (!o || typeof o !== 'object') o = { port: args[0], host: args[1] };
  const host = String(o.host || 'localhost');
  if (!o.path && !/^(127\.0\.0\.1|localhost|::1)$/.test(host)) {
    process.nextTick(() => this.destroy(new Error(`network refused by test: ${host}`)));
    return this;
  }
  return realConnect.apply(this, args);
};

const PRO = 'dch_live_weakmatchnexttest0001';
const ROWS = Array.from({ length: 3 }, (_, i) => ({
  source_table: 'market_narratives', kind: 'market_narrative', score: 0.75, cosine: 0.7,
  text: `Market ${i} — power constraints`, cite: { market: `m${i}`, url: `https://dchub.cloud/markets/m${i}/deep-dive` },
}));
const body = (low) => ({ ok: true, count: ROWS.length, results: ROWS, corpus: ['market_narratives'],
  answerable: !low, low_confidence: low, intent: 'conceptual' });

let S, PORT, httpServer, stub, prevBase;
beforeAll(async () => {
  await new Promise((resolve) => {
    stub = createServer((req, res) => {
      let b = '';
      req.on('data', (c) => { b += c; });
      req.on('end', () => {
        const url = new URL(req.url, 'http://_');
        res.setHeader('content-type', 'application/json');
        if (url.pathname === '/api/v1/keys/validate') {
          let key = '';
          try { key = JSON.parse(b || '{}').api_key || ''; } catch (_) {}
          res.end(JSON.stringify(key === PRO
            ? { valid: true, tier: 'pro', developer_id: 'dev_wm', email: 'wm@example.com' }
            : { valid: false, tier: 'free' }));
          return;
        }
        if (url.pathname === '/api/v1/mcp/session-key') { res.statusCode = 404; res.end('{}'); return; }
        if (url.pathname === '/api/v1/rag/search') {
          res.end(JSON.stringify(body(/water/.test(url.searchParams.get('q') || ''))));
          return;
        }
        res.end('{}');
      });
    });
    stub.listen(0, '127.0.0.1', resolve);
  });
  prevBase = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  S = await import('../server.mjs');
  await new Promise((resolve) => { httpServer = S.app.listen(0, '127.0.0.1', resolve); });
  PORT = httpServer.address().port;
});
afterAll(async () => {
  await new Promise((r) => (httpServer ? httpServer.close(r) : r()));
  await new Promise((r) => (stub ? stub.close(r) : r()));
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE;
  else process.env.DCHUB_API_BASE = prevBase;
  net.Socket.prototype.connect = realConnect;
});

let _id = 1;
async function call(name, args, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: _id++, method: 'tools/call', params: { name, arguments: args } }),
  });
  const raw = await res.text();
  const data = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
  const j = JSON.parse(data);
  const text = (j.result?.content || []).map((c) => c.text || '').join('\n');
  let first = null;
  try { first = JSON.parse(j.result.content[0].text); } catch (_) {}
  return { text, first };
}

const TWIN = { semantic_search: 'search_intelligence', search_intelligence: 'semantic_search' };
const ARG = (tool, q) => (tool === 'semantic_search' ? { q } : { query: q });

describe('weak_match_next: a weak retrieval result says the twin tool returns the same records', () => {
  for (const [label, headers] of [['keyless', {}], ['pro key', { 'x-api-key': PRO }]]) {
    for (const tool of ['semantic_search', 'search_intelligence']) {
      it(`${tool} (${label}): low_confidence result names ${TWIN[tool]} as a dead end and the retry`, async () => {
        const { first } = await call(tool, ARG(tool, 'markets with water constraints'), headers);
        expect(first?.low_confidence).toBe(true);
        expect(first.weak_match_next).toContain(`${TWIN[tool]} reads the same index`);
        expect(first.weak_match_next).toContain('do not call it');
        expect(first.weak_match_next).toContain(`Call ${tool} once more`);
      }, 60000);
      it(`${tool} (${label}): a confident result carries no hint`, async () => {
        const { first } = await call(tool, ARG(tool, 'behind-the-meter gas'), headers);
        expect(first?.low_confidence).toBe(false);
        expect(first).not.toHaveProperty('weak_match_next');
      }, 60000);
    }
  }
});

describe('withWeakMatchNext (pure)', () => {
  it('leaves other tools, arrays and non-objects alone', () => {
    const d = { low_confidence: true };
    expect(withWeakMatchNext(d, 'get_news')).toBe(d);
    expect(withWeakMatchNext([d], 'semantic_search')).toEqual([d]);
    expect(withWeakMatchNext(null, 'semantic_search')).toBeNull();
  });
  it('keeps a hint the backend already set', () => {
    const d = { low_confidence: true, weak_match_next: 'x' };
    expect(withWeakMatchNext(d, 'semantic_search').weak_match_next).toBe('x');
  });
});
