// Every wall asks for the email, with the key line first (owner 2026-11-30).
//
// Funnel quota_wall_hits.by_tool_email_ask_7d to 11-29: 885 of 1,622 top-25 walled hits carried an email ask. The rest
// were digest-only (get_grid_intelligence 106, get_refined_queue 78, get_power_availability_timeline 65 ...) or carried
// nothing. Root cause, measured with this harness on origin/main: the key line went out once per (session, tool), so
// the same tool's second wall in a session read the digest line alone; the plan's digest paragraph never carried it;
// and with DCHUB_WALL_IDENTITY_V2 on the key line was swapped for another sentence.
//
// Pinned here, through the real /mcp handler (lean on, the plain stub, a keyless caller, one MCP session, each tool
// called twice so the repeat wall is covered):
//   * every digest-class wall, on every wall status it produces, carries WALL_KEY_LINE, AHEAD of the digest line, the
//     digest line still second; the wall row's email_ask is 'key_line' and offers_shown names email_key;
//   * the key line and the digest line it leads say no "$", no pricing "free", no "trial" and no plan name;
//   * an argument error ("region required") is the plain hint: no "Withheld here", no preview banner, no offer, no
//     quota_wall_hit row;
//   * all of it behind DCHUB_WALL_KEY_LINE_FIRST (default OFF): CONTROL, unset brings back today's digest-only repeat
//     wall, so the sweep can fail. The argument-error fix is on by default (kill switch DCHUB_ARG_ERROR_NOT_WALL=0).
import { LEAD_KEY_TOOLS, RETURNING_KEY_LINE_RE } from '../lib/wall-key-line.mjs';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import net from 'node:net';
import http from 'node:http';
import { startHarness, fenceNetwork, GUESS_ARGS } from './helpers/claude-directory-harness.mjs';
import { WALL_KEY_LINE, WALL_KEY_LINE_KEYED, WALL_KEY_LINE_RE as KEY_LINE_RE, KEY_LINE_RE as OLD_KEY_LINE_RE, keyLine } from '../lib/wall-key-line.mjs';
import { OFFER_LINE } from '../lib/keyless-answer-first.mjs';
import { PREVIEW_SAME_SENTENCE, buildFreeDecisionTaste } from '../lib/free-decision-taste.mjs';

process.env.DCHUB_KEYLESS_FIRST_FULL = '0';   // the walled preview, not the keyless first full answer
process.env.DCHUB_KEYLESS_SITE_FULL = '0';    // the site wall, not the daily site lane

// The digest-class tools the funnel listed (and the plain stub walls), plus the Land & Power / Pro-only ones.
const TOOLS = ['get_grid_intelligence', 'get_refined_queue', 'get_interconnection_queue', 'get_energy_prices',
  'get_pipeline', 'rank_markets', 'get_tax_incentives', 'get_grid_data', 'list_transactions', 'get_intelligence_index',
  'compare_isos', 'compare_sites', 'generate_site_analysis', 'get_composite_site_score', 'analyze_site',
  'get_power_availability_timeline', 'get_infrastructure', 'get_permitting_intel', 'get_facility',
  'get_retirement_headroom', 'search_facilities'];
// Pricing / plan words the offer copy may never carry.
const PRICING = /\$|\bfree\b|\btrial\b|\b(?:Pro|Developer|Enterprise|Starter|Founding|Business)\b|\/pricing|per month|\/mo\b/i;
const DIGEST = '`subscribe_digest`';

const ROWS = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: 'Row ' + i, market: 'dallas', capacity_mw: 100 + i, score: 50 + i }));
let H, fence, anonCount = 0;
const events = [];
const CLIENT_PORTS = new Set();
const _peer = net.Socket.prototype._getpeername;
// The server reads this file's sockets as an outside peer (so no call reads as an execute_plan loopback step).
net.Socket.prototype._getpeername = function _getpeername() {
  const p = _peer.call(this);
  if (H && this.server && this.localPort === H.PORT && p && CLIENT_PORTS.has(p.port)) return { ...p, address: '203.0.113.7' };
  return p;
};
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({
    env: { DCHUB_WALL_ISERROR: '0', DCHUB_PREVIEW_ISERROR: '0', DCHUB_ANON_DAILY_CAP: '20' },
    extraRoutes: (p, req, body) => {
      if (p === '/api/v1/mcp/funnel-event') { if (body && body.event === 'quota_wall_hit') events.push(body); return { ok: true }; }
      if (p === '/api/v1/mcp/anon-usage') return { count: anonCount };
      if (p === '/api/v1/relay/short') return { ok: true, url: 'https://dchub.cloud/u/abcdef' };
      if (p.startsWith('/api/v1/mcp/') || p.startsWith('/api/v1/keys/') || p.startsWith('/api/v1/sources/')) return undefined;
      return { success: true, count: 12, total_count: 12, data: ROWS, results: ROWS, items: ROWS, markets: ROWS, rows: ROWS };
    },
  });
}, 60_000);
afterAll(async () => { net.Socket.prototype._getpeername = _peer; if (H) await H.stop(); if (fence) fence.restore(); });
beforeEach(() => { process.env.DCHUB_WALL_KEY_LINE_FIRST = '1'; });
afterEach(() => { delete process.env.DCHUB_WALL_KEY_LINE_FIRST; delete process.env.DCHUB_WALL_IDENTITY_V2; delete process.env.DCHUB_ARG_ERROR_NOT_WALL; });

function rpc(headers, body) {
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: H.PORT, path: '/mcp', method: 'POST', agent: false,
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
        'content-length': Buffer.byteLength(data), ...headers } }, (res) => {
      let raw = '';
      res.on('data', (ch) => { raw += ch; });
      res.on('end', () => {
        const b = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
        let msg = null; try { msg = JSON.parse(b); } catch (_) { /* not JSON */ }
        resolve({ msg, headers: res.headers });
      });
    });
    req.on('socket', (s) => {
      const note = () => { const lp = s.localPort; CLIENT_PORTS.add(lp); s.once('close', () => CLIENT_PORTS.delete(lp)); };
      if (s.localPort) note(); else s.once('connect', note);
    });
    req.on('error', reject);
    req.end(data);
  });
}
let ip = 1, rid = 100;
const freshIp = () => `198.51.${100 + Math.floor(ip / 250)}.${(ip++ % 250) + 1}`;
async function session() {
  const hdr = { 'user-agent': 'node', 'x-dc-client-ip': freshIp() };
  const init = await rpc(hdr, { jsonrpc: '2.0', id: rid++, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cursor', version: '1.0' } } });
  const sid = init.headers['mcp-session-id'];
  await rpc({ ...hdr, 'mcp-session-id': sid }, { jsonrpc: '2.0', method: 'notifications/initialized' });
  return { ...hdr, 'mcp-session-id': sid };
}
async function call(name, args, hdr) {
  const before = events.length;
  const r = await rpc(hdr, { jsonrpc: '2.0', id: rid++, method: 'tools/call', params: { name, arguments: args } });
  const result = r.msg && r.msg.result;
  const mine = () => events.slice(before).filter((e) => e.tool === name);
  for (let i = 0; i < 15 && !mine().length; i++) await new Promise((res) => setTimeout(res, 10));
  await new Promise((res) => setTimeout(res, 30));
  const content = (result && result.content) || [];
  const prose = content.filter((b) => b && b.type === 'text' && typeof b.text === 'string' && !/^\s*[{[]/.test(b.text))
    .map((b) => b.text).join('\n');
  return { result, prose, rows: mine() };
}
// The paragraph that names `subscribe_digest` (the digest line).
const digestPara = (prose) => prose.split(/\n\n|\n/).find((p) => p.includes(DIGEST)) || '';

// Every digest-class wall over TOOLS, each called twice in one session: { status -> [problems] }, walls seen.
async function sweep() {
  const bad = [], statuses = new Set();
  let walls = 0;
  for (const name of TOOLS) {
    const s = await session();
    for (const n of [1, 2]) {
      const c = await call(name, GUESS_ARGS, s);
      for (const e of c.rows) {
        // Email-class walls (an email opens more of the answer) keep their own email unlock ask: not this rule.
        if (['line', 'link', 'link_exit', 'bind_field'].includes(e.email_ask)) continue;
        walls++;
        statuses.add(e.wall_status);
        const where = `${name} #${n} ${e.wall_status}`;
        // Change 3 (2026-12-01): the LEAD_KEY_TOOLS walls carry the returning key line alone (no digest line at all).
        const m = c.prose.match(new RegExp((LEAD_KEY_TOOLS.has(e.tool) ? RETURNING_KEY_LINE_RE : KEY_LINE_RE).source));
        if (LEAD_KEY_TOOLS.has(e.tool) && c.prose.includes(DIGEST)) bad.push(`${where}: digest line on a lead-key wall`);
        if (e.email_ask !== 'key_line') bad.push(`${where}: email_ask ${e.email_ask || 'none'}`);
        if (!(e.offers_shown || []).includes('email_key')) bad.push(`${where}: offers_shown ${(e.offers_shown || []).join('+')}`);
        if (!m) { bad.push(`${where}: no key line [${c.prose.replace(/\s+/g, ' ').slice(0, 200)}]`); continue; }
        const d = c.prose.indexOf(DIGEST);
        if (d >= 0 && d < m.index) bad.push(`${where}: digest line ahead of the key line`);
        for (const [label, t] of [['key line', m[0]], ['digest line', digestPara(c.prose)]]) {
          const hit = t.match(PRICING);
          if (hit) bad.push(`${where}: ${label} says "${hit[0]}"`);
        }
      }
    }
  }
  return { bad, statuses, walls };
}

describe('the key line (pure)', () => {
  it('is the keyless answer-first line, word for word, and names no price, plan or trial', () => {
    expect(WALL_KEY_LINE).toBe(OFFER_LINE);
    expect(keyLine()).toBe(WALL_KEY_LINE);
    expect(keyLine({ keyed: true })).toBe(WALL_KEY_LINE_KEYED);
    // Flag off: today's line, unchanged.
    expect(keyLine({ env: {} })).toMatch(new RegExp(OLD_KEY_LINE_RE.source));
    expect(keyLine({ env: {} })).not.toBe(WALL_KEY_LINE);
    for (const l of [WALL_KEY_LINE, WALL_KEY_LINE_KEYED]) {
      expect(l).not.toMatch(PRICING);
      expect(l.match(new RegExp(KEY_LINE_RE.source, 'g'))).toHaveLength(1);
    }
    expect(PREVIEW_SAME_SENTENCE).not.toMatch(PRICING);
    expect(PREVIEW_SAME_SENTENCE).not.toMatch(/does not deepen/);
  });
});

describe('the taste note says only what is true (item 3)', () => {
  const PJM = { iso: 'PJM', demand_mw: 96939, as_of: '2026-11-30T00:00:00Z', demand_24h: [{ t: '2026-11-30T00', mw: 96939 }],
    peak_mw: 1, min_mw: 1, generation_mix_mw: { gas: 1 } };
  it('flag on: no "does not deepen" next to the key line, and no "trial"; the legacy (frozen profile) copy is unchanged', () => {
    const on = buildFreeDecisionTaste('get_grid_intelligence', PJM, {}).envelope._taste_note;
    expect(on).toContain(PREVIEW_SAME_SENTENCE);
    expect(on).not.toMatch(/does not deepen|\btrial\b/);
    const legacy = buildFreeDecisionTaste('get_grid_intelligence', PJM, { legacyWallCopy: true }).envelope._taste_note;
    expect(legacy).toContain('a DC Hub key, a trial key or a bound email does not deepen it.');
  });
  it('CONTROL: flag off is today\'s sentence', () => {
    delete process.env.DCHUB_WALL_KEY_LINE_FIRST;
    const off = buildFreeDecisionTaste('get_grid_intelligence', PJM, {}).envelope._taste_note;
    expect(off).toContain('A DC Hub key, a trial key or a bound email does not deepen it.');
    expect(off).not.toContain(PREVIEW_SAME_SENTENCE);
  });
});

describe('every wall carries the key line, ahead of the digest line', () => {
  it.each([
    ['the trial / Pro / Land & Power walls', 0, ['trial_used']],
    ['the anonymous hard wall', 999, ['anon_hard_wall']],
    ['the anonymous soft cap', 25, []],
  ])('%s: every digest-class wall, first and repeat', async (_l, count, mustSee) => {
    anonCount = count;
    const { bad, statuses, walls } = await sweep();
    console.warn(`wall-key-line-first: anon=${count} ${walls} digest-class walls, statuses ${[...statuses].sort().join(',')}`);
    expect(bad).toEqual([]);
    expect(walls, 'digest-class walls seen').toBeGreaterThan(5);
    for (const s of mustSee) expect([...statuses], 'wall statuses seen').toContain(s);
  }, 300_000);

  it('with DCHUB_WALL_IDENTITY_V2 on (production) the key line is not swapped for another sentence', async () => {
    process.env.DCHUB_WALL_IDENTITY_V2 = '1';
    anonCount = 0;
    const { bad, walls } = await sweep();
    expect(bad).toEqual([]);
    expect(walls).toBeGreaterThan(5);
  }, 300_000);

  it('CONTROL: DCHUB_WALL_KEY_LINE_FIRST unset brings back the digest-only repeat wall (the sweep can fail)', async () => {
    delete process.env.DCHUB_WALL_KEY_LINE_FIRST;
    anonCount = 0;
    const { bad } = await sweep();
    expect(bad.some((b) => /#2 trial_used: email_ask digest_line/.test(b)), bad.slice(0, 5).join('\n')).toBe(true);
  }, 300_000);
});

describe('an argument error is not a wall (item 4)', () => {
  it('get_grid_intelligence with no region: the plain hint, no "Withheld here", no offer, no wall row', async () => {
    anonCount = 0;
    const s = await session();
    for (const n of [1, 2, 3]) {
      const c = await call('get_grid_intelligence', {}, s);
      const all = ((c.result && c.result.content) || []).map((b) => b.text || '').join('\n');
      expect(all, `call ${n}`).toContain('region required');
      expect(all, `call ${n}`).not.toMatch(/Withheld here|is a preview at this access level|subscribe_digest|get_api_key|For your human/);
      expect(c.rows, `call ${n}: quota_wall_hit rows`).toEqual([]);
      expect(c.result.structuredContent && c.result.structuredContent.trial_preview, `call ${n}`).not.toBe(true);
    }
  }, 60_000);

  it('CONTROL: DCHUB_ARG_ERROR_NOT_WALL=0 brings back the wall copy on it', async () => {
    process.env.DCHUB_ARG_ERROR_NOT_WALL = '0';
    anonCount = 0;
    const s = await session();
    const c = await call('get_grid_intelligence', {}, s);
    expect(c.rows.length).toBeGreaterThan(0);
  }, 60_000);
});
