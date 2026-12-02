// wall-lead-key-tools-1201.test.mjs: Grok -> Brain 2026-12-01 change 3 (server.mjs _leadKeyLineWall).
// On search and search_facilities (analyze_site shares the set), a keyless caller with no email on file, seen for the
// FIRST time, reads the returning wall's one offer: the key line naming KEY_KEEPS, DCHUB_API_KEY optional, no digest,
// no "free", marked key_line / email_key. Real /mcp handler, stub backend, no network, production wall flags on.
// get_pipeline (not in the set) keeps today's digest offer; DCHUB_WALL_LEAD_KEY_TOOLS=0 restores today's search wall.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import net from 'node:net';
import http from 'node:http';
import { startHarness, fenceNetwork, GUESS_ARGS } from './helpers/claude-directory-harness.mjs';
import { RETURNING_KEY_LINE_RE } from '../lib/wall-key-line.mjs';
import { KEY_KEEPS, NOTE_F_WORDS } from '../lib/continuity-ask.mjs';

const PROD_FLAGS = ['DCHUB_WALL_KEY_LINE_FIRST', 'DCHUB_WALL_COPY_V2', 'DCHUB_WALL_IDENTITY_V2', 'DCHUB_WALL_OFFER_FLOOR_V2',
  'DCHUB_WALL_PACK_FIRST', 'DCHUB_WALL_PAID_LINE', 'DCHUB_WALL_RELAY_EVERYWHERE', 'DCHUB_WALL_VALUE_FIRST', 'DCHUB_WALL_ALERT_LINE',
  'DCHUB_WALL_EMAIL_TELL', 'DCHUB_KEYLESS_FULL_TRIAL'];
// Non-boolean production values (Railway dchub-mcp-server, read 2026-12-01) that make a keyless caller wall.
const PROD_VALUES = { DCHUB_ANON_DAILY_CAP: '30' };   // the stub's anon-usage count (999) is past it: the call walls
const saved = {};

let anonCount = 999;   // 999 = past the hard wall (10x the cap); a test sets 45 for the soft cap
describe('change 3: the key line leads the busiest keyless walls', () => {
  let H, fence; const events = [];
  const ROWS = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: 'Row ' + i, market: 'dallas', capacity_mw: 100 + i, score: 50 + i }));
  beforeAll(async () => {
    for (const k of PROD_FLAGS) { saved[k] = process.env[k]; process.env[k] = '1'; }
    for (const [k, v] of Object.entries(PROD_VALUES)) { saved[k] = process.env[k]; process.env[k] = v; }
    fence = fenceNetwork();
    H = await startHarness({ env: { DCHUB_WALL_ISERROR: '0', DCHUB_PREVIEW_ISERROR: '0' }, extraRoutes: async (p, req, body) => {
      if (p === '/api/v1/mcp/funnel-event') { if (body && body.event === 'quota_wall_hit') events.push(body); return { ok: true }; }
      if (p === '/api/v1/mcp/anon-usage') return { ok: true, count: anonCount };
      if (p === '/api/v1/mcp/anon-returning') return { ok: true, returning: false };   // never seen before
      if (p === '/api/v1/relay/short') return { ok: true, url: 'https://dchub.cloud/u/abcdef' };
      if (p.startsWith('/api/v1/mcp/') || p.startsWith('/api/v1/keys/') || p.startsWith('/api/v1/sources/')) return undefined;
      return { success: true, count: 12, total_count: 12, data: ROWS, results: ROWS, items: ROWS, markets: ROWS, rows: ROWS };
    } });
  }, 60_000);
  afterAll(async () => {
    if (H) await H.stop(); if (fence) fence.restore();
    for (const k of [...PROD_FLAGS, ...Object.keys(PROD_VALUES)]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  });
  afterEach(() => { delete process.env.DCHUB_WALL_LEAD_KEY_TOOLS; anonCount = 999; });
  const _peer = net.Socket.prototype._getpeername; const PORTS = new Set();
  beforeAll(() => { net.Socket.prototype._getpeername = function () { const p = _peer.call(this); if (H && this.localPort === H.PORT && p && PORTS.has(p.port)) return { ...p, address: '203.0.113.9' }; return p; }; });
  afterAll(() => { net.Socket.prototype._getpeername = _peer; });
  let rid = 1; let n = 1;
  const rpc = (headers, body) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: H.PORT, path: '/mcp', method: 'POST', agent: false, headers: { 'content-type': 'application/json',
      accept: 'application/json, text/event-stream', 'content-length': Buffer.byteLength(data), ...headers } }, (res) => {
      let raw = ''; res.on('data', (c) => { raw += c; });
      res.on('end', () => { const b = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
        let m = null; try { m = JSON.parse(b); } catch (_) { /* not JSON */ } resolve(m); });
    });
    req.on('socket', (s) => { const note = () => PORTS.add(s.localPort); if (s.localPort) note(); else s.once('connect', note); });
    req.on('error', reject); req.end(data);
  });
  async function call(name) {
    const before = events.length;
    const m = await rpc({ 'user-agent': 'node', 'x-dc-client-ip': `198.51.91.${n++}` },
      { jsonrpc: '2.0', id: rid++, method: 'tools/call', params: { name, arguments: GUESS_ARGS[name] || { query: 'dallas' } } });
    for (let i = 0; i < 40 && !events.slice(before).some((e) => e.tool === name); i++) await new Promise((r) => setTimeout(r, 10));
    const prose = ((m && m.result && m.result.content) || []).filter((b) => b && b.type === 'text' && !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');
    return { prose, rows: events.slice(before).filter((e) => e.tool === name) };
  }

  it.each(['search', 'search_facilities'])('%s, first-time keyless: one key line naming KEY_KEEPS, no digest, key_line', async (name) => {
    const { prose, rows } = await call(name);
    expect(rows.length, 'the call walled').toBeGreaterThan(0);
    const got = prose.match(new RegExp(RETURNING_KEY_LINE_RE.source, 'g')) || [];
    expect(got, 'the key line, once').toHaveLength(1);
    expect(got[0]).toContain(KEY_KEEPS);
    expect(got[0]).toContain('DCHUB_API_KEY is optional.');
    expect(NOTE_F_WORDS.test(got[0])).toBe(false);
    expect(prose).not.toMatch(/subscribe_digest/);
    for (const e of rows) {
      expect(e.email_ask).toBe('key_line');
      expect(e.offers_shown).toContain('email_key');
      expect(e.offers_shown).not.toContain('digest');
    }
  });

  it('CONTROL: get_pipeline (not in the set) keeps its digest offer', async () => {
    const { prose, rows } = await call('get_pipeline');
    expect(rows.length).toBeGreaterThan(0);
    expect(prose).toMatch(/`subscribe_digest`/);
    expect(prose).not.toMatch(new RegExp(RETURNING_KEY_LINE_RE.source));
  });

  it('CONTROL: DCHUB_WALL_LEAD_KEY_TOOLS=0 brings back today\'s search wall', async () => {
    process.env.DCHUB_WALL_LEAD_KEY_TOOLS = '0';
    const { prose, rows } = await call('search');
    expect(rows.length).toBeGreaterThan(0);
    expect(prose).toMatch(/`subscribe_digest`/);
    expect(prose).not.toMatch(new RegExp(RETURNING_KEY_LINE_RE.source));
  });

  // Live 2026-12-02: a real sessionless caller past 30 calls read the cap wall's own "Give your email" ask, never this line.
  it.each(['search', 'search_facilities'])('%s at the daily soft cap, no session: the key line once, no second ask', async (name) => {
    anonCount = 45;
    const { prose, rows } = await call(name);
    expect(rows.map((e) => [e.wall_status, e.email_ask])).toEqual([['anon_daily_cap', 'key_line']]);
    const got = prose.match(new RegExp(RETURNING_KEY_LINE_RE.source, 'g')) || [];
    expect(got, 'the key line, once').toHaveLength(1);
    expect(prose).toContain('A keyed caller is not subject to this anonymous limit.');
    expect(prose).not.toMatch(/Give your email to keep this answer|make ONE call|subscribe_digest/);
    expect(prose.match(/Ask your (?:user|human)/g)).toHaveLength(1);
    expect(NOTE_F_WORDS.test(prose.split('\n').find((l) => l.includes(KEY_KEEPS)))).toBe(false);
    expect(rows[0].offers_shown).toContain('email_key');
    expect(rows[0].offers_shown).not.toContain('digest');
  });

  it('CONTROL at the soft cap: get_pipeline, and search under the kill switch, do not read this line', async () => {
    anonCount = 45;
    const other = await call('get_pipeline');
    expect(other.rows.length).toBeGreaterThan(0);
    expect(other.prose).not.toMatch(new RegExp(RETURNING_KEY_LINE_RE.source));
    process.env.DCHUB_WALL_LEAD_KEY_TOOLS = '0';
    const off = await call('search');
    expect(off.rows.map((e) => [e.wall_status, e.email_ask])).toEqual([['anon_daily_cap', 'line']]);
    expect(off.prose).toMatch(/Ask your human for their email, then make ONE call/);
    expect(off.prose).not.toMatch(new RegExp(RETURNING_KEY_LINE_RE.source));
  });
});
