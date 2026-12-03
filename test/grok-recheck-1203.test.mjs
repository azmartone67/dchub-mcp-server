// Grok -> Brain acceptance recheck 2026-12-02 (evening): the Dallas 5 MW first full answer, the person's line on it, and the
// first search wall's key line. The fixture is the live keyless answer of 2026-12-03 04:53Z (links replaced).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';
import { planLeadText, planLeadHasNoFigure, directAnswerHead, factLines } from '../lib/plan-lead-text.mjs';
import { withValueFirst } from '../lib/wall-value-first.mjs';
import * as FFH from '../lib/first-full-human-line.mjs';
import * as SKW from '../lib/session-key-at-wall.mjs';
import { coloSignals } from '../lib/colocation-plan.mjs';
import { KEY_KEEPS, NOTE_F_WORDS } from '../lib/continuity-ask.mjs';
import { DIRECTORY_PROFILE } from '../lib/chatgpt-directory.mjs';
import { CLAUDE_PROFILE } from '../lib/claude-directory.mjs';
import { RETURNING_KEY_LINE } from '../lib/wall-key-line.mjs';

const DALLAS = () => JSON.parse(fs.readFileSync(new URL('./fixtures/dallas-5mw-first-full-1203.json', import.meta.url), 'utf8'));
const Q = 'Which colocation facilities in Dallas have power available for 5 MW?';
const text = (b) => (b && typeof b.text === 'string' ? b.text : '');

describe('the plan lead reads the compact first answer', () => {
  it('the live Dallas answer leads with its ERCOT figure and is not a no-figure answer', () => {
    const t = planLeadText(DALLAS());
    expect(t).toMatch(/465\.8 GW waiting in the interconnection queue/);
    expect(t).not.toMatch(/no figure in them could be summarised/);
    expect(planLeadHasNoFigure(DALLAS())).toBe(false);
  });
  it('figures under executed[].figures are read when there is no direct sentence', () => {
    const p = DALLAS(); delete p.answer;
    expect(factLines(p.executed).length).toBeGreaterThan(0);
    expect(planLeadText(p)).toMatch(/\d/);
    expect(planLeadText(p)).not.toMatch(/no figure in them could be summarised/);
  });
  it('CONTROL: an answer with no figure is still a no-figure answer', () => {
    const p = { _entity: 'plan_execution', intent: Q, answer: '6 reads ran for this question: get_grid_intelligence; the key figures are in executed[].',
      executed: [{ step: 1, tool: 'get_grid_intelligence', status: 'executed', figures: {} }] };
    expect(directAnswerHead(p)).toBe('');
    expect(planLeadText(p)).toMatch(/no figure in them could be summarised/);
    expect(planLeadHasNoFigure(p)).toBe(true);
  });
  it('CONTROL: a sentence that only repeats the question number states no figure', () => {
    expect(directAnswerHead({ intent: Q, answer: 'DC Hub looked for 5 MW in Dallas.' })).toBe('');
  });
});

describe('a served first full answer is not called a preview', () => {
  it('the previews sentence goes only when every step was full', () => {
    const p = DALLAS(); p.first_full_answer = { used: 1, limit: 1 };
    expect(planLeadText(p)).not.toMatch(/came back as previews/);
    p.executed[0].status = 'gated_preview';
    expect(planLeadText(p)).toMatch(/came back as previews/);
  });
});

describe('withheld lines follow an answer that leads', () => {
  const r = () => ({ content: [{ type: 'text', text: 'ERCOT: 465.8 GW.' }, { type: 'text', text: '{"a":1}' }] });
  it('answerFirst puts them after, the default keeps them first', () => {
    const lines = ['Withheld here: x.', 'See the full answer: https://dchub.cloud/u/abc123'];
    expect(text(withValueFirst(r(), lines, { answerFirst: true }).content[0])).toMatch(/^ERCOT: 465\.8 GW\.\n\nWithheld here/);
    expect(text(withValueFirst(r(), lines).content[0])).toMatch(/^Withheld here/);
    const dead = r(); dead.content[0].text = '3 lookups ran, and no figure in them could be summarised here.';
    expect(text(withValueFirst(dead, lines, { answerFirst: true }).content[0])).toMatch(/^Withheld here/);
  });
});

describe("the person's line on a first full answer", () => {
  const full = () => { const sc = DALLAS(); sc.first_full_answer = { used: 1, limit: 1 };
    return { content: [{ type: 'text', text: 'ERCOT: 465.8 GW.' }, { type: 'text', text: JSON.stringify(sc) },
      { type: 'text', text: '→ **For your human:** ' + sc.human_message }], structuredContent: sc }; };
  it('replaces the preview / licence copy everywhere', () => {
    const out = FFH.withFirstFullHumanLine(full());
    const msg = FFH.firstFullHumanMessage('https://dchub.cloud/u/abc123');
    expect(out.structuredContent.human_message).toBe(msg);
    expect(JSON.stringify(out)).not.toMatch(/got a preview|licence: https/);
    expect(out.content.map(text).join('\n')).toContain(msg);
    expect(NOTE_F_WORDS.test(msg)).toBe(false);
    expect(msg).not.toMatch(/free|\$|plan|licen[cs]e/i);
  });
  it('CONTROL: an uncounted answer, a preview step and no link are left alone', () => {
    const a = full(); a.structuredContent.first_full_answer = { used: 0, not_counted: 'no_figure' };
    const b = full(); b.structuredContent.executed[0].status = 'gated_preview';
    const c = full(); delete c.structuredContent.human_url;
    for (const r of [a, b, c]) expect(FFH.withFirstFullHumanLine(r)).toBe(r);
  });
});

describe('the key line at the top of a wall', () => {
  const wall = (...extra) => ({ content: [{ type: 'text', text: 'Dallas (DataBank) and 2 more.' }, { type: 'text', text: '{}' },
    ...extra.map((t) => ({ type: 'text', text: t }))] });
  it('names what a key keeps, and passes the copy rules', () => {
    for (const l of [SKW.KEY_MAKING_LINE, SKW.KEY_EMAIL_LINE]) {
      expect(l).toContain(KEY_KEEPS); expect(NOTE_F_WORDS.test(l)).toBe(false); expect(l).not.toMatch(/free|\$/i);
    }
    expect(text(SKW.withKeyLead(wall(), { making: true }).content[0]).split('\n')[0]).toBe(SKW.KEY_MAKING_LINE);
    expect(text(SKW.withKeyLead(wall(), {}).content[0]).split('\n')[0]).toBe(SKW.KEY_EMAIL_LINE);
  });
  it('a key already handed over moves up, once', () => {
    const out = SKW.withKeyLead(wall(SKW.keyLine('dch_trial_T1')), { key: 'dch_trial_T1' });
    const all = out.content.map(text).join('\n');
    expect(text(out.content[0]).startsWith(SKW.keyLine('dch_trial_T1'))).toBe(true);
    expect(all.split('dch_trial_T1').length).toBe(2);
  });
  it('a key line the wall already has moves up instead of being said twice', () => {
    const all = SKW.withKeyLead(wall('Intro\n' + RETURNING_KEY_LINE), {}).content.map(text).join('\n');
    expect(all.split('A DC Hub key keeps').length).toBe(2);
    expect(all.startsWith(RETURNING_KEY_LINE)).toBe(true);
  });
  it('a wall that already asks for an email is not asked again', () => {
    const t = text(SKW.withKeyLead(wall('Call `get_api_key` with their email.'), {}).content[0]);
    expect(t).not.toMatch(/Ask your user/);
  });
});

describe('the server step', () => {
  const ON = { DCHUB_SESSION_KEY_AT_WALL: '1' };
  const wall = () => ({ content: [{ type: 'text', text: 'Dallas (DataBank).' }, { type: 'text', text: '{}' }],
    structuredContent: { preview_only: true, upgrade_required: true, for_your_human: { url: 'https://dchub.cloud/upgrade/h/x' } } });
  const ctx = (sid, extra = {}) => ({ session_id: sid, platform: 'claude-code', client_ip: '203.0.113.90', user_agent: 'claude-code/2.0', ...extra });
  it('a session this replica did not open gets the line, with no claim that a key is being made; once', async () => {
    const S = await import('../server.mjs');
    Object.assign(process.env, ON);
    const c = ctx('h-other-replica-0123456789abcdef0123456789');
    const a = S._sessionKeyLeadStep(wall(), 'search', c);
    expect(text(a.content[0])).toMatch(/^A DC Hub key keeps /);
    expect(text(a.content[0])).not.toMatch(/making one/);
    expect(text(S._sessionKeyLeadStep(wall(), 'search', c).content[0])).toMatch(/^Dallas/);
  });
  it('CONTROL: flag off, another key, another tool, ChatGPT, the directory / Claude profiles and no session are untouched', async () => {
    const S = await import('../server.mjs');
    let i = 0; const sid = () => 'h-control-' + (++i) + '-0123456789abcdef0123456789';
    const same = (name, c) => { const w = wall(); expect(S._sessionKeyLeadStep(w, name, c)).toBe(w); };
    const prev = process.env.DCHUB_SESSION_KEY_AT_WALL;
    process.env.DCHUB_SESSION_KEY_AT_WALL = '0'; same('search', ctx(sid()));
    process.env.DCHUB_SESSION_KEY_AT_WALL = '1';
    same('search', ctx(sid(), { api_key: 'dch_live_x' }));
    same('analyze_site', ctx(sid()));
    same('search', ctx(sid(), { platform: 'chatgpt' }));
    same('search', ctx(sid(), { profile: DIRECTORY_PROFILE }));
    same('search', ctx(sid(), { profile: CLAUDE_PROFILE }));
    same('search', ctx(undefined));
    if (prev === undefined) delete process.env.DCHUB_SESSION_KEY_AT_WALL; else process.env.DCHUB_SESSION_KEY_AT_WALL = prev;
  });
});

describe('a colocation facility question is a colocation plan', () => {
  it('the subject decides, the power words describe it', () => {
    expect(coloSignals(Q, {}).facility_ask).toBe(true);
    expect(coloSignals('Is there power available for 5 MW colocation in Dallas?', {})?.facility_ask || false).toBe(false);
    expect(coloSignals('How much power is available for a 100 MW colocation campus in PJM?', {})?.facility_ask || false).toBe(false);
  });
});

// ── The real /mcp handler, only the backend stubbed ────────────────────────────────────────────────────────────────
const DAY = new Date().toISOString().slice(0, 10);
const FAC = Array.from({ length: 5 }, (_, i) => ({ id: 'f' + i, name: 'Dallas DC ' + i, provider: 'Op ' + i, city: 'Dallas', state: 'TX',
  country: 'US', market: 'dallas', capacity_mw: 20 + i, status: 'operational', as_of: DAY }));
let H, fence;
const CLIENT_PORTS = new Set();
const _peer = net.Socket.prototype._getpeername;
net.Socket.prototype._getpeername = function _getpeername() {
  const p = _peer.call(this);
  if (H && this.server && this.localPort === H.PORT && p && CLIENT_PORTS.has(p.port)) return { ...p, address: '203.0.113.7' };
  return p;
};
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({
    env: { DCHUB_WALL_ISERROR: '0', DCHUB_PREVIEW_ISERROR: '0', DCHUB_WALL_VALUE_FIRST: '1', DCHUB_WALL_RELAY_EVERYWHERE: '1',
      DCHUB_WALL_COPY_V2: '1', DCHUB_WALL_IDENTITY_V2: '1', DCHUB_SESSION_KEY_AT_WALL: '1', DCHUB_KEYLESS_FIRST_FULL_ENERGY: '1', DCHUB_INTERNAL_KEY: 'grok-recheck-internal-key' },
    extraRoutes: (p) => {
      if (p === '/api/v1/relay/short') return { ok: true, url: 'https://dchub.cloud/u/abcdef' };
      if (p === '/api/v1/keys/auto-mint') return { ok: true, api_key: 'dch_trial_RECHECK0001' };
      if (p.startsWith('/api/v1/mcp/') || p.startsWith('/api/v1/keys/') || p.startsWith('/api/v1/sources/')) return undefined;
      if (p === '/api/v1/interconnection-queue/snapshot') return { as_of: DAY, by_iso: [{ iso: 'ERCOT', kind: 'generation', capacity_gw: 465.8,
        total_gw: 465.8, queued_generation_gw: 465.8, generation_gw: 465.8, projects: 1900, as_of: DAY }] };
      return { success: true, ok: true, iso: 'ERCOT', as_of: DAY, collected_at: DAY, count: 5, total: 5, total_count: 5,
        queued_generation_gw: 465.8, queue_depth_gw: 465.8, demand_mw: 52337, data: FAC, results: FAC, facilities: FAC };
    },
  });
}, 60_000);
afterAll(async () => { net.Socket.prototype._getpeername = _peer; if (H) await H.stop(); if (fence) fence.restore(); });
function rpc(headers, body) {
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: H.PORT, path: '/mcp', method: 'POST', agent: false,
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream',
        'content-length': Buffer.byteLength(data), ...headers } }, (res) => {
      let raw = ''; res.on('data', (ch) => { raw += ch; });
      res.on('end', () => {
        const b = raw.includes('data: ') ? raw.split('\n').filter((l) => l.startsWith('data: ')).map((l) => l.slice(6)).join('') : raw;
        let msg = null; try { msg = JSON.parse(b); } catch (_) { /* not JSON */ }
        resolve({ msg, headers: res.headers });
      });
    });
    req.on('socket', (s) => { const note = () => { const lp = s.localPort; CLIENT_PORTS.add(lp); s.once('close', () => CLIENT_PORTS.delete(lp)); };
      if (s.localPort) note(); else s.once('connect', note); });
    req.on('error', reject); req.end(data);
  });
}
let n = 0;
async function open(client) {
  const hdr = { 'user-agent': 'node', 'x-dc-client-ip': '198.51.100.' + (140 + (++n)) };
  const init = await rpc(hdr, { jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: client, version: '1.0' } } });
  const h = { ...hdr, 'mcp-session-id': init.headers['mcp-session-id'] };
  await rpc(h, { jsonrpc: '2.0', method: 'notifications/initialized' });
  let id = 1;
  return async (name, args) => (await rpc(h, { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })).msg.result;
}
const shape = (r) => JSON.stringify(r.content.map((b) => text(b).slice(0, 500)), null, 1);

describe('over /mcp, keyless', () => {
  for (const who of ['claude-code', 'grok']) {
    it(`${who}: the Dallas 5 MW question spends its first full answer on a figure, then previews`, async () => {
      const call = await open(who);
      const a = await call('execute_plan', { intent: Q });
      const t0 = text(a.content[0]);
      expect(a.structuredContent.first_full_answer, shape(a)).toMatchObject({ used: 1 });
      expect(a.structuredContent.first_full_answer.not_counted).toBeUndefined();
      expect(t0, shape(a)).not.toMatch(/Withheld here|no figure in them could be summarised/);
      expect(t0, shape(a)).toMatch(/Dallas/);
      expect(t0, shape(a)).toMatch(/ERCOT grid: .*465\.8 GW/);
      expect(JSON.stringify(a), shape(a)).not.toMatch(/got a preview of execute_plan/);
      expect(a.structuredContent.human_url, shape(a)).toMatch(/^https:\/\/dchub\.cloud\//);
      expect(a.structuredContent.human_message).toMatch(/^Your AI assistant got a full DC Hub answer\./);
      const b = await call('execute_plan', { intent: Q });
      expect(b.structuredContent.first_full_answer && b.structuredContent.first_full_answer.used === 1
        && b.structuredContent.executed.every((e) => e.depth === 'full'), shape(b)).toBeFalsy();
    }, 30_000);
  }
  it('claude-code: the first search_facilities wall opens with the key line, the next answer hands the key over', async () => {
    const call = await open('claude-code');
    const a = await call('search_facilities', { city: 'Dallas', state: 'TX', limit: 5 });
    expect(a.content.map(text).join('\n'), shape(a)).toMatch(/Withheld here|For your human/);   // it is a wall
    const p0 = text(a.content.find((b) => !/^\s*[{[]/.test(text(b))));
    expect(p0, shape(a)).toMatch(/^A DC Hub key keeps /);
    expect(p0).toContain(KEY_KEEPS);
    expect(a.content.map(text).join('\n').split('A DC Hub key keeps').length, shape(a)).toBe(2);
    await new Promise((r) => setTimeout(r, 200));
    const b = await call('search_facilities', { city: 'Dallas', state: 'TX', limit: 5 });
    expect(JSON.stringify(b), shape(b)).toContain('dch_trial_');
  }, 30_000);
  it('grok: the same wall leads with the key line and never says a key is being made', async () => {
    const call = await open('grok');
    const a = await call('search_facilities', { city: 'Dallas', state: 'TX', limit: 5 });
    const all = a.content.map(text).join('\n');
    expect(text(a.content[0]), shape(a)).toMatch(/^A DC Hub key keeps /);
    expect(all).not.toMatch(/making one for this session|Ask your user for their email/);
  }, 30_000);
});
