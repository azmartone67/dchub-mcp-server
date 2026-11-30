// save-market-nudge-1130.test.mjs -- return-reason item 1 (owner 2026-11-30): DCHUB_SAVE_MARKET_NUDGE, default OFF.
// Pins:
//   - the line: under 200 characters, names save_to_shortlist and set_market_alert, says a key is needed and to ask
//     the user, no pricing words (NOTE_F_WORDS + price / paid / upgrade / plan names);
//   - flag off: the very object, no counter call;
//   - keyed: once per (session, market); a second market in the session gets its own line;
//   - keyless: at most once per session, whatever the market;
//   - two replicas agree through the shared counter; counter down = no line (fail closed);
//   - never on an error, a wall, a preview, a gated answer, a non-market tool, no market, the frozen / review profiles,
//     a loopback step, QA or bots;
//   - server.mjs's real step (_saveMarketNudgeStep) end to end over the lib, with the server's skip rules.
// NO real network.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as SMN from '../lib/save-market-nudge.mjs';
import { createNudgeMemo } from '../lib/email-nudge-once.mjs';
import { NOTE_F_WORDS } from '../lib/continuity-ask.mjs';
import { DIRECTORY_PROFILE } from '../lib/chatgpt-directory.mjs';
import { CLAUDE_PROFILE } from '../lib/claude-directory.mjs';
import { CORE_PROFILE } from '../lib/core-profile.mjs';

const FULL = () => ({ content: [{ type: 'text', text: '{"ok":true,"market_slug":"dallas","rows":[1,2]}' }, { type: 'text', text: 'Source: DC Hub' }],
  structuredContent: { ok: true, market_slug: 'dallas', rows: [1, 2], citation: { completeness: 'full' } } });
const counter = () => { const m = new Map(); const calls = []; return { calls,
  consume: async (k) => { calls.push(k); const n = (m.get(k) || 0) + 1; m.set(k, n); return n; } }; };
const ON = { DCHUB_SAVE_MARKET_NUDGE: '1' };
const lines = (r) => (r.content || []).filter((b) => typeof b.text === 'string' && b.text.includes(SMN.SAVE_MARKET_MARKER)).length;
const step = async (r, tool, o) => (await SMN.saveMarketNudgeStep(r, tool, { env: ON, identity: 'sid:s1', market: 'dallas', ...o }));

describe('the line', () => {
  it('under 200 characters, names both tools and the key, no pricing words', () => {
    const s = SMN.SAVE_MARKET_LINE;
    expect(s.length).toBeLessThan(200);
    expect(s).toBe('To track this market across sessions, call save_to_shortlist (or set_market_alert) — needs a key; ask your user first.');
    expect(NOTE_F_WORDS.test(s), s).toBe(false);
    expect(/\$|\b(price|prices|pricing|paid|upgrade|subscription|allowance|limit|pro|plan|plans|trial|free|starter|enterprise)\b/i.test(s), s).toBe(false);
    expect(s.startsWith(SMN.SAVE_MARKET_MARKER)).toBe(true);
  });
});

describe('the flag', () => {
  it('default OFF: unset and off spellings return the same object and ask no counter', async () => {
    for (const env of [{}, { DCHUB_SAVE_MARKET_NUDGE: '' }, ...['0', 'false', 'no', 'off', 'maybe'].map((v) => ({ DCHUB_SAVE_MARKET_NUDGE: v }))]) {
      const C = counter(); const r = FULL();
      const out = await SMN.saveMarketNudgeStep(r, 'execute_plan', { env, identity: 'sid:s1', market: 'dallas', memo: createNudgeMemo(), consume: C.consume });
      expect(out.result).toBe(r); expect(out.shown).toBe(false); expect(C.calls).toEqual([]);
    }
  });
});

describe('keyed: once per market per session', () => {
  it('same market twice: one line; the existing items and structuredContent are the same objects', async () => {
    const C = counter(); const memo = createNudgeMemo(); const r = FULL();
    const o1 = await step(r, 'get_market_intel', { memo, consume: C.consume, keyed: true });
    expect(o1.shown).toBe(true);
    expect(o1.result.content.length).toBe(r.content.length + 1);
    for (let i = 0; i < r.content.length; i++) expect(o1.result.content[i]).toBe(r.content[i]);
    expect(o1.result.structuredContent).toBe(r.structuredContent);
    expect(o1.result.content.at(-1)).toEqual({ type: 'text', text: SMN.SAVE_MARKET_LINE });
    const o2 = await step(FULL(), 'execute_plan', { memo, consume: C.consume, keyed: true });
    expect(o2.shown).toBe(false);
  });
  it('a second market in the same session gets its own line; a third call on either does not', async () => {
    const C = counter(); const memo = createNudgeMemo();
    const seq = [['dallas', true], ['phoenix', true], ['dallas', false], ['phoenix', false], ['Phoenix', false]];
    for (const [m, want] of seq) expect((await step(FULL(), 'execute_plan', { memo, consume: C.consume, keyed: true, market: m })).shown, m).toBe(want);
  });
  it('another session gets its own line for the same market', async () => {
    const C = counter(); const memo = createNudgeMemo();
    expect((await step(FULL(), 'execute_plan', { memo, consume: C.consume, keyed: true, identity: 'sid:a' })).shown).toBe(true);
    expect((await step(FULL(), 'execute_plan', { memo, consume: C.consume, keyed: true, identity: 'sid:b' })).shown).toBe(true);
  });
});

describe('keyless: at most once per session', () => {
  it('two markets, one session: one line in all', async () => {
    const C = counter(); const memo = createNudgeMemo();
    const shown = [];
    for (const m of ['dallas', 'phoenix', 'atlanta', 'dallas']) shown.push((await step(FULL(), 'execute_plan', { memo, consume: C.consume, keyed: false, market: m })).shown);
    expect(shown).toEqual([true, false, false, false]);
  });
});

describe('across replicas', () => {
  it('two replicas, alternating, keyless: shown exactly once', async () => {
    const C = counter(); const reps = [createNudgeMemo(), createNudgeMemo()];
    const shown = [];
    for (let i = 0; i < 6; i++) shown.push((await step(FULL(), 'execute_plan', { memo: reps[i % 2], consume: C.consume })).shown);
    expect(shown).toEqual([true, false, false, false, false, false]);
  });
  it('two replicas, keyed, two markets: once per market', async () => {
    const C = counter(); const reps = [createNudgeMemo(), createNudgeMemo()];
    const shown = [];
    for (let i = 0; i < 6; i++) shown.push((await step(FULL(), 'execute_plan', { memo: reps[i % 2], consume: C.consume, keyed: true, market: i < 3 ? 'dallas' : 'phoenix' })).shown);
    expect(shown).toEqual([true, false, false, true, false, false]);
  });
  it('an identity this replica already showed: no line and no second counter call, even if the counter would say first', async () => {
    const calls = []; const always1 = async (k) => { calls.push(k); return 1; };
    const memo = createNudgeMemo();
    expect((await step(FULL(), 'execute_plan', { memo, consume: always1 })).shown).toBe(true);
    expect((await step(FULL(), 'execute_plan', { memo, consume: always1 })).shown).toBe(false);
    expect(calls.length).toBe(1);
  });
  it('counter down, throwing or malformed: no line (fail closed)', async () => {
    for (const bad of [async () => null, async () => { throw new Error('x'); }, async () => 'one', undefined]) {
      const r = FULL();
      const out = await step(r, 'execute_plan', { memo: createNudgeMemo(), consume: bad });
      expect(out.shown).toBe(false); expect(out.result).toBe(r);
    }
  });
  it('the shared key is hashed (no session id in it) and differs per market only for keyed callers', () => {
    const k1 = SMN.sharedKey(SMN.onceKey('sid:abc', { keyed: true, market: 'dallas' }));
    const k2 = SMN.sharedKey(SMN.onceKey('sid:abc', { keyed: true, market: 'phoenix' }));
    const k3 = SMN.sharedKey(SMN.onceKey('sid:abc', { keyed: false, market: 'dallas' }));
    const k4 = SMN.sharedKey(SMN.onceKey('sid:abc', { keyed: false, market: 'phoenix' }));
    expect(k1).not.toBe(k2); expect(k3).toBe(k4);
    for (const k of [k1, k2, k3]) expect(k).not.toContain('abc');
  });
});

describe('never on', () => {
  const C = () => counter();
  const cases = {
    'an error (isError)': () => ({ ...FULL(), isError: true }),
    'an error field': () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: { error: 'boom' } }),
    'ok false': () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: { ok: false } }),
    'a quota wall': () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: { quota_wall: true } }),
    'a pro wall': () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: { pro_wall: { tier: 'pro' } } }),
    'an _upgrade block': () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: { _upgrade: { tier: 'anon_daily_cap' } } }),
    'a partial preview': () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: { completeness: 'partial_preview' } }),
    'a withheld field': () => ({ content: [{ type: 'text', text: 'x' }], structuredContent: { mw_withheld: true } }),
    'empty content': () => ({ content: [], structuredContent: { ok: true } }),
  };
  for (const [label, mk] of Object.entries(cases)) {
    it(label, async () => {
      const k = C(); const r = mk();
      const out = await step(r, 'execute_plan', { memo: createNudgeMemo(), consume: k.consume });
      expect(out.shown).toBe(false); expect(out.result).toBe(r); expect(k.calls).toEqual([]);
    });
  }
  it('gated (server judgement), skip, no market, no identity, a non-market tool, a saving tool', async () => {
    for (const [tool, o] of [['execute_plan', { gated: true }], ['execute_plan', { skip: true }], ['execute_plan', { market: '' }],
      ['execute_plan', { market: 'not a slug!' }], ['execute_plan', { identity: '' }], ['get_grid_data', {}], ['save_to_shortlist', {}],
      ['set_market_alert', {}], ['get_api_key', {}], ['get_changes', {}]]) {
      const k = C(); const r = FULL();
      const out = await step(r, tool, { memo: createNudgeMemo(), consume: k.consume, ...o });
      expect(out.result, tool + JSON.stringify(o)).toBe(r); expect(k.calls).toEqual([]);
    }
  });
  it('a result that already carries the line gets no second copy', async () => {
    const k = C(); const r = SMN.appendSaveMarketLine(FULL());
    const out = await step(r, 'execute_plan', { memo: createNudgeMemo(), consume: k.consume });
    expect(out.result).toBe(r); expect(lines(out.result)).toBe(1);
  });
});

describe('marketOf', () => {
  it('args first, then the planner, then the answer', () => {
    expect(SMN.marketOf({ market: 'Northern Virginia' }, 'dallas', { market_slug: 'phoenix' })).toBe('northern-virginia');
    expect(SMN.marketOf({ intent: 'x' }, ['', 'dallas'], { market_slug: 'phoenix' })).toBe('dallas');
    expect(SMN.marketOf({}, '', { market_slug: 'phoenix' })).toBe('phoenix');
    expect(SMN.marketOf({}, '', {})).toBe('');
    expect(SMN.marketOf(null, null, null)).toBe('');
  });
});

describe('server.mjs: the real step', () => {
  let S; const prev = {};
  const ENV = ['DCHUB_API_BASE', 'DCHUB_INTERNAL_KEY', 'DCHUB_SAVE_MARKET_NUDGE'];
  beforeAll(async () => {
    for (const k of ENV) prev[k] = process.env[k];
    process.env.DCHUB_API_BASE = 'http://127.0.0.1:9';   // never reached: every test passes its own counter
    delete process.env.DCHUB_SAVE_MARKET_NUDGE;
    S = await import('../server.mjs');
  }, 60000);
  afterAll(() => { for (const k of ENV) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } });

  it('flag off: the very object', async () => {
    const k = counter(); const r = FULL();
    expect(await S._saveMarketNudgeStep(r, 'execute_plan', { market: 'dallas' }, { session_id: 'srv-off' }, k.consume, {})).toBe(r);
    expect(k.calls).toEqual([]);
  });
  it('keyed session: once per market; keyless session: once', async () => {
    const k = counter();
    const kc = { session_id: 'srv-keyed-1', api_key: 'dchub_test_x', client_ip: '198.18.60.1' };
    const got = [];
    for (const m of ['dallas', 'dallas', 'phoenix', 'phoenix']) got.push(lines(await S._saveMarketNudgeStep(FULL(), 'execute_plan', { market: m }, kc, k.consume, ON)));
    expect(got).toEqual([1, 0, 1, 0]);
    const ac = { session_id: 'srv-anon-1', client_ip: '198.18.60.2' };
    const got2 = [];
    for (const m of ['dallas', 'phoenix', 'atlanta']) got2.push(lines(await S._saveMarketNudgeStep(FULL(), 'get_market_intel', { market: m }, ac, k.consume, ON)));
    expect(got2).toEqual([1, 0, 0]);
  });
  it('the plan\'s resolved market counts when the args name none', async () => {
    const k = counter(); const r = { ...FULL(), structuredContent: { ok: true, rows: [1] } };
    const out = await S._saveMarketNudgeStep(r, 'execute_plan', { intent: 'power near dallas' },
      { session_id: 'srv-plan-1', _wallIdPlanMarket: ['dallas'] }, k.consume, ON);
    expect(lines(out)).toBe(1);
  });
  it('skips: QA, bots, the frozen / review / core profiles, ChatGPT, a loopback step', async () => {
    for (const c of [
      { session_id: 'sk1', user_agent: 'dchub-qa-readonly' }, { session_id: 'sk2', qa_marker: true },
      { session_id: 'sk3', user_agent: 'SomeCrawlerBot/1.0' },
      { session_id: 'sk4', profile: DIRECTORY_PROFILE }, { session_id: 'sk5', profile: CLAUDE_PROFILE }, { session_id: 'sk6', profile: CORE_PROFILE },
      { session_id: 'sk7', source: 'meta-muse' }, { session_id: 'sk8', platform: 'chatgpt' }, { session_id: 'sk9', loopback_step: true },
    ]) {
      const k = counter(); const r = FULL();
      expect(await S._saveMarketNudgeStep(r, 'execute_plan', { market: 'dallas' }, c, k.consume, ON), JSON.stringify(c)).toBe(r);
      expect(k.calls).toEqual([]);
    }
  });
  it('a walled answer (server _gatedAnswer) is never touched', async () => {
    // required_plan is a wall only server.mjs's _gatedAnswer (_isRelayWall) reads; the lib's own full-answer test
    // passes it, so this case pins that the server's gated judgement is wired in.
    for (const sc of [{ _gated: true, market_slug: 'dallas' }, { ok: true, market_slug: 'dallas', required_plan: 'pro' }]) {
      const k = counter();
      const r = { content: [{ type: 'text', text: 'Preview.' }], structuredContent: sc };
      expect(await S._saveMarketNudgeStep(r, 'get_market_intel', { market: 'dallas' }, { session_id: 'srv-wall-' + JSON.stringify(sc).length }, k.consume, ON), JSON.stringify(sc)).toBe(r);
      expect(k.calls).toEqual([]);
    }
  });
  it('the step posts to the shared counter with its own bucket', async () => {
    let seen = null;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => { seen = { url: String(url), body: JSON.parse(init.body) }; return { ok: true, json: async () => ({ ok: true, n: 1 }) }; };
    try { expect(await S._saveMarketConsume('smn:abc')).toBe(1); } finally { globalThis.fetch = realFetch; }
    expect(seen.url).toMatch(/\/api\/v1\/mcp\/full-cap\/consume$/);
    expect(seen.body).toEqual({ identity: 'smn:abc', tool: SMN.SAVE_MARKET_BUCKET, cap: 1 });
  });
});
