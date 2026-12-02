// A gated execute_plan answer opens with the answer for Grok too, the relay line after it (Grok -> Brain 2026-12-01,
// item 4; live probe 2026-12-02 17:38Z, client grok-acc-1202: content[0] was only "Withheld here: ... See the full
// answer: <link>" and content[1] "Tell the user: ..."). The paywall contract put its line and the plan's JSON in one
// block, so the fact header and the plain lead, which read block 0 as the plan's JSON, did nothing.
// Real /mcp handler and real plan steps (each a loopback tools/call that meets its own gate); only the backend is stubbed.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import net from 'node:net';
import http from 'node:http';
import { startHarness, fenceNetwork } from './helpers/claude-directory-harness.mjs';
import * as PC from '../lib/paywall-contract.mjs';
import * as VF from '../lib/wall-value-first.mjs';
import { capToolResultText } from '../lib/grok-profile.mjs';
import { WALL_COPY_VERSION } from '../lib/wall-user-line.mjs';

process.env.DCHUB_KEYLESS_FIRST_FULL = '0';   // the gated preview, not the keyless first full answer
const DAY = new Date().toISOString().slice(0, 10);
const ROWS = Array.from({ length: 25 }, (_, i) => ({ project_name: 'Proj ' + i, queue_id: 'AF' + i, capacity_mw: 200 + i,
  county: 'York', state: 'PA', iso: 'PJM', fuel_type: 'Gas', queue_status: 'Active' }));
let H, fence;
const CLIENT_PORTS = new Set();
const _peer = net.Socket.prototype._getpeername;
// The server reads this file's own sockets as an outside peer, so only the plan's steps are loopback calls.
net.Socket.prototype._getpeername = function _getpeername() {
  const p = _peer.call(this);
  if (H && this.server && this.localPort === H.PORT && p && CLIENT_PORTS.has(p.port)) return { ...p, address: '203.0.113.7' };
  return p;
};
beforeAll(async () => {
  fence = fenceNetwork();
  H = await startHarness({
    env: { DCHUB_WALL_ISERROR: '0', DCHUB_PREVIEW_ISERROR: '0', DCHUB_WALL_VALUE_FIRST: '1', DCHUB_WALL_RELAY_EVERYWHERE: '1',
      DCHUB_WALL_COPY_V2: '1', DCHUB_WALL_IDENTITY_V2: '1', DCHUB_INTERNAL_KEY: 'grok-plan-lead-internal-key' },
    extraRoutes: (p) => {
      if (p === '/api/v1/relay/short') return { ok: true, url: 'https://dchub.cloud/u/abcdef' };
      if (p.startsWith('/api/v1/mcp/') || p.startsWith('/api/v1/keys/') || p.startsWith('/api/v1/sources/')) return undefined;
      return { success: true, ok: true, iso: 'PJM', as_of: DAY, collected_at: DAY, count: 25, total_count: 25, project_count: 25,
        queued_generation_gw: 373.2, projects: ROWS, data: ROWS, results: ROWS };
    },
  });
}, 60_000);
afterAll(async () => { net.Socket.prototype._getpeername = _peer; if (H) await H.stop(); if (fence) fence.restore(); });

function rpc(path, headers, body) {
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: H.PORT, path, method: 'POST', agent: false,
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
let n = 0;
async function plan(client, path = '/mcp') {
  const hdr = { 'user-agent': 'node', 'x-dc-client-ip': '198.51.100.' + (40 + (++n)) };
  const init = await rpc(path, hdr, { jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: client, version: '1.0' } } });
  const sid = init.headers['mcp-session-id'];
  const h = sid ? { ...hdr, 'mcp-session-id': sid } : hdr;
  await rpc(path, h, { jsonrpc: '2.0', method: 'notifications/initialized' });
  const r = await rpc(path, h, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'execute_plan',
    arguments: { intent: 'interconnection queue and energy prices in PJM for a 200 MW campus', iso: 'PJM' } } });
  return r.msg.result;
}
const text = (b) => (b && typeof b.text === 'string' ? b.text : '');
const shape = (r) => r.content.map((b) => text(b).slice(0, 400));

describe('gated execute_plan: the answer leads, the relay follows', () => {
  for (const who of ['grok', 'cursor']) {
    it(`${who}: content[0] states the plan's answer and the relay line is not ahead of it`, async () => {
      const r = await plan(who);
      const t0 = text(r.content[0]);
      const all = r.content.map(text).join('\n');
      expect(all, JSON.stringify(shape(r), null, 1)).toMatch(/Withheld here: /);   // the answer is gated: not a vacuous pass
      expect(t0, JSON.stringify(shape(r), null, 1)).toMatch(/373\.2 GW/);
      expect(t0).not.toMatch(/^(Withheld here|Tell the user|See the full answer)/);
      expect(r.structuredContent.fact_header).toMatch(/^SOURCE: DC Hub/);
    });
  }
  it('CONTROL: the kill switch brings back the live defect (Grok opens with "Withheld here", no figure)', async () => {
    process.env.DCHUB_PLAN_CONTRACT_ANSWER_FIRST = '0';
    try {
      const t0 = text((await plan('grok')).content[0]);
      expect(t0).toMatch(/^Withheld here: /);
      expect(t0).not.toMatch(/373\.2 GW/);
    } finally { delete process.env.DCHUB_PLAN_CONTRACT_ANSWER_FIRST; }
  });
  for (const [path, client] of [['/mcp/chatgpt', 'openai-mcp'], ['/mcp/claude', 'claude-ai'], ['/mcp/muse', 'meta-ai']]) {
    it(`${path} is the same with the fix on and off`, async () => {
      const norm = (r) => r.content.map((b) => text(b).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T').replace(/"(?:ms|total_ms|elapsed_ms)":\d+/g, 'MS')
        .replace(/plan_[0-9a-f]+/g, 'PLAN'));
      const on = await plan(client, path);
      process.env.DCHUB_PLAN_CONTRACT_ANSWER_FIRST = '0';
      let off; try { off = await plan(client, path); } finally { delete process.env.DCHUB_PLAN_CONTRACT_ANSWER_FIRST; }
      expect(on.content.length).toBeGreaterThan(0);
      expect(text(on.content[0])).toMatch(/PJM/);
      expect(norm(on)).toEqual(norm(off));
    });
  }
});

describe('applyPaywallContract planAnswerFirst', () => {
  const sc = { _entity: 'plan_execution', gated: true, upgrade_url: 'https://dchub.cloud/x', results: [1, 2], answer: 'A' };
  const base = { content: [{ type: 'text', text: JSON.stringify(sc) }], structuredContent: sc };
  const opts = { arm: 'grok', offer: 'pack', relayUrl: 'https://dchub.cloud/upgrade/h/abc.' + '0'.repeat(32) };
  it('puts the plan JSON in its own first block, the contract line after it', () => {
    const r = PC.applyPaywallContract(base, 'execute_plan', { ...opts, planAnswerFirst: true });
    expect(JSON.parse(r.content[0].text)._entity).toBe('plan_execution');
    expect(r.content[1].text).not.toContain('"_entity"');
    expect(r.content[1].text).toMatch(/\(agent: /);
  });
  it('without it (the frozen seat) and for any other tool the one-block layout is unchanged', () => {
    const old = PC.applyPaywallContract(base, 'execute_plan', opts);
    expect(old.content).toHaveLength(1);
    const q = { ...sc, _entity: 'queue' };
    const b = { content: [{ type: 'text', text: JSON.stringify(q) }], structuredContent: q };
    expect(PC.applyPaywallContract(b, 'get_interconnection_queue', { ...opts, planAnswerFirst: true }))
      .toEqual(PC.applyPaywallContract(b, 'get_interconnection_queue', opts));
  });
});

describe('the person\'s line on a gated plan', () => {
  it('goes on the contract block after the JSON; the JSON block stays JSON', async () => {
    const S = await import('../server.mjs');
    const line = 'For your human: open https://dchub.cloud/upgrade/h/abc.' + '0'.repeat(32);
    const sc = { _entity: 'plan_execution', ok: true, upgrade_url: 'https://dchub.cloud/x', results: [1, 2], answer: 'A',
      copy_version: WALL_COPY_VERSION, show_to_user: true, user_message: line };
    const r = S._ctxALS.run({ tier: 'anonymous', platform: 'grok', client_name_raw: 'grok', session_id: 'sess-line' },
      () => S._paywallContractStep({ content: [{ type: 'text', text: JSON.stringify(sc) }], structuredContent: sc }, 'execute_plan'));
    expect(r.content).toHaveLength(2);
    expect(JSON.parse(r.content[0].text)._entity).toBe('plan_execution');
    expect(r.content[1].text).toMatch(/^For your human: open https:\/\/dchub\.cloud\/upgrade\/h\/abc/);
    expect(r.content[1].text).not.toMatch(/Tell the user/);
  });
});

describe('a grid answer leads with its own dated demand', () => {
  it('PJM demand, dated by its period (live 2026-12-02: the lead was only "Withheld here: DCPI sub-scores, ...")', () => {
    expect(VF.headlineOf({ iso: 'PJM', demand_mw: 100058, demand_period: '2026-12-02T16' }))
      .toEqual({ text: 'PJM demand 100,058 MW', when: 'as of 2026-12-02' });
  });
  it('names the grid the answer is for, not the argument', () => {
    expect(VF.headlineOf({ iso: 'AZPS', demand_mw: 4100, demand_period: '2026-12-02T16' }, { iso: 'PHOENIX' }).text).toBe('AZPS demand 4,100 MW');
  });
  it('no date, no figure or no grid name: no line', () => {
    expect(VF.headlineOf({ iso: 'PJM', demand_mw: 100058 })).toBe(null);
    expect(VF.headlineOf({ iso: 'PJM', demand_mw: null, demand_period: '2026-12-02T16' })).toBe(null);
    expect(VF.headlineOf({ demand_mw: 5, demand_period: '2026-12-02T16' })).toBe(null);
  });
});

describe('Grok size cap keeps the dated figure on top', () => {
  const VALUE = 'PJM demand 94,901 MW (DC Hub, as of 2026-12-02).\nWithheld here: DCPI sub-scores.\nSee the full answer: https://dchub.cloud/u/abcdef';
  const HUMAN = '\u2192 **For your human:** Your AI assistant got a preview of get_grid_intelligence from DC Hub: https://dchub.cloud/u/abcdef';
  const DATA = JSON.stringify({ iso: 'PJM', rows: Array.from({ length: 400 }, (_, i) => ({ id: i, name: 'row number ' + i })) });
  const cap = (first) => capToolResultText({ content: [first, DATA, HUMAN].map((t) => ({ type: 'text', text: t })), structuredContent: { iso: 'PJM' } },
    { tool: 'get_grid_intelligence', max: 12000 });
  it('the value line first, the relay line and the cap note after it', () => {
    const t = cap(VALUE).content.map((b) => b.text);
    expect(DATA.length).toBeGreaterThan(12000);          // over the cap, so the reorder really runs
    expect(t[0]).toBe(VALUE);
    expect(t.slice(1).join('\n')).toMatch(/For your human/);
    expect(t.filter((x) => x.startsWith('PJM demand'))).toHaveLength(1);
  });
  it('a block with no dated figure is not a lead: the relay line keeps its place near the top', () => {
    const t = cap('Withheld here: DCPI sub-scores.\nSee the full answer: https://dchub.cloud/u/abcdef').content.map((b) => b.text);
    expect(t[0]).toMatch(/For your human/);
  });
});
