// keyless-answer-first.test.mjs — Fix 1, the keyless answer-first publish-parity tier (lib/keyless-answer-first.mjs,
// DCHUB_KEYLESS_ANSWER_FIRST, default OFF).
//
//   D) flag off = byte for byte what origin/main serves (test/fixtures/kaf-flag-off-baseline.json was captured from
//      origin/main by test/helpers/kaf-snapshot.mjs; that helper's normalizer only masks per-run tokens and clocks).
//      Runs FIRST in this file, on a fresh server module, exactly as the capture did.
//   A) every emitted fact has an as_of date;  B) no fact outside the parity list;  C) at most 10 rows.
//   E) the frozen / review profiles (/mcp/chatgpt, /mcp/claude, /mcp/muse, /mcp/core) and Grok are never seated, and
//      their answers do not move with the flag on.
//   F) get_power_availability_timeline is not in the tier: keyless, flag on, it answers exactly as flag off.
//   plus: block order and size targets, no bare null / "None", copy rules, stages qa / holdout / all, the holdout arm
//   keeps today's answer, call rows carry the arm and the answer-first status, no repeat cache, DCPI hold #117162, and the
//   descriptions.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import * as K from '../lib/keyless-answer-first.mjs';
import { armFor } from '../lib/monetization-experiments.mjs';
import { createHash } from 'node:crypto';
import * as H from './helpers/kaf-snapshot.mjs';
import { slimTool, SLIM_DESC_MAX } from '../lib/list-slim.mjs';

const BASELINE = JSON.parse(readFileSync(new URL('./fixtures/kaf-flag-off-baseline.json', import.meta.url), 'utf8'));
const log = { urls: [], track: [] };
let S, TOOLS, restore;
const ENV_KEYS = ['DCHUB_API_BASE', 'DCHUB_INTERNAL_KEY', 'DCHUB_QUOTA_HINT', K.KAF_FLAG];
const prev = {};
let facts = H.FACTS;

beforeAll(async () => {
  for (const k of ENV_KEYS) prev[k] = process.env[k];
  process.env.DCHUB_INTERNAL_KEY = 'kaf-snapshot-key-not-real';
  process.env.DCHUB_API_BASE = H.KAF_BASE;
  process.env.DCHUB_QUOTA_HINT = '1';
  delete process.env[K.KAF_FLAG];
  restore = H.installFetch(log, null);
  // the facts mock is swappable per test
  const inner = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input && input.url ? input.url : input);
    if (url.startsWith(H.KAF_BASE + K.KAF_FACTS_PATH)) {
      log.urls.push(new URL(url).pathname + new URL(url).search);
      return facts ? new Response(JSON.stringify(structuredClone(facts)), { status: 200, headers: { 'content-type': 'application/json' } })
        : new Response('{"error":"not_found"}', { status: 404 });
    }
    return inner(input, init);
  };
  S = await import('../server.mjs');
  TOOLS = S.createServer()._registeredTools;
}, 60_000);
afterAll(() => {
  if (restore) restore();
  for (const k of ENV_KEYS) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
});
afterEach(() => { delete process.env[K.KAF_FLAG]; facts = H.FACTS; S._kafFactsMemoForTest.clear(); });

const settle = () => new Promise((r) => setTimeout(r, 30));
const texts = (r) => (r.content || []).map((b) => b.text || '');
const bytes = (v) => Buffer.byteLength(typeof v === 'string' ? v : JSON.stringify(v), 'utf8');
const ipArm = (ip) => armFor('ip-' + createHash('sha256').update(ip).digest('hex'), K.KAF_TEST);
function ipIn(arm, base) { for (let i = 1; i < 250; i++) { const ip = `${base}.${i}`; if (ipArm(ip) === arm) return ip; } throw new Error('no ip'); }
let n = 100;
const keyless = (over = {}) => { n += 1; return H.seat(n, over); };
const QA = { user_agent: 'cursor/1.0 dchub-qa-readonly' };
const CASES = Object.fromEntries(H.CASES);

describe('D) flag off: byte-identical to origin/main', () => {
  it('the five tools, keyless and QA-marked, normalized, equal the origin/main capture', async () => {
    // Same order and seats as the capture (fresh module, first calls of the process).
    const snap = await H.snapshot(S, TOOLS);
    const qa = await H.snapshot(S, TOOLS, { seatOver: QA, offset: 20 });
    expect(snap).toEqual(BASELINE.keyless);
    expect(qa).toEqual(BASELINE.qa);
    expect(log.urls.some((u) => u.startsWith(K.KAF_FACTS_PATH)), 'no facts read with the flag off').toBe(false);
  });
  it('the five descriptions equal origin/main with the flag off, and with stages qa and holdout', () => {
    expect(H.descriptions(S)).toEqual(BASELINE.descriptions);
    for (const v of ['qa', 'holdout', '1', 'on', 'true']) {
      process.env[K.KAF_FLAG] = v;
      expect(H.descriptions(S), v).toEqual(BASELINE.descriptions);
    }
  });
  it('unknown flag values are off', () => {
    for (const v of ['', '1', 'on', 'true', 'yes', 'QAX', 'holdout50']) expect(K.kafMode({ [K.KAF_FLAG]: v }), v).toBe('off');
    expect(K.kafMode({ [K.KAF_FLAG]: ' QA ' })).toBe('qa');
  });
  it('the step returns the very same result object when the call is not seated', async () => {
    const r = { content: [{ type: 'text', text: 'x' }] };
    expect(await S._keylessAnswerFirstStep(r, 'get_grid_intelligence', { iso: 'PJM' }, {})).toBe(r);
    expect(S._kafEnter({}, 'get_grid_intelligence', { iso: 'PJM' })).toBeUndefined();
  });
});

async function served(name, over = QA, args = CASES[name]) {
  process.env[K.KAF_FLAG] = 'qa';
  return H.callTool(S, TOOLS, name, args, keyless(over));
}

describe('A/B/C) publish parity on every served answer', () => {
  for (const name of K.KAF_TOOLS) {
    it(`${name}: facts dated, parity-only, <= 10 rows, sizes, block order, no null`, async () => {
      const r = await served(name);
      const a = r.structuredContent.answer;
      expect(a, 'answer object').toBeTruthy();
      expect(a.facts.length).toBeGreaterThan(0);
      for (const f of a.facts) {
        expect(f.as_of, f.name).toMatch(/^\d{4}-\d{2}-\d{2}$/);                       // A
        expect(Object.keys(K.PARITY_FACTS), f.name).toContain(f.name);               // B
        expect(f.source.startsWith('https://dchub.cloud/'), f.source).toBe(true);
        expect(typeof f.value).toBe('number');
      }
      expect((a.rows || []).length).toBeLessThanOrEqual(K.KAF_MAX_ROWS);              // C
      for (const row of a.rows || []) expect(row.as_of).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const t = texts(r);
      expect(t[1]).toMatch(/^Source: DC Hub \(dchub\.cloud\), as of \d{4}-\d{2}-\d{2}$/);
      expect(t[t.length - 1]).toBe(K.OFFER_LINE);
      expect(t[0]).toBe(a.headline);
      for (const x of t) expect(bytes(x)).toBeLessThanOrEqual(K.KAF_TEXT_BUDGET);
      expect(bytes(r.structuredContent)).toBeLessThanOrEqual(K.KAF_SC_BUDGET);
      const all = JSON.stringify(r);
      expect(all).not.toMatch(/:null\b|\bNone\b/);
      // copy rules
      expect(t.join(' ')).not.toMatch(/\bfree\b|\$\d+\s*\/\s*mo|\b(Developer|Pro|Starter|Enterprise|Founding)\b|\b\d+ tools\b/);
      if (/DCPI/.test(t[0])) expect(t[0].indexOf('Data Center Power Index (DCPI)')).toBe(t[0].indexOf('DCPI') - 'Data Center Power Index ('.length);
      expect(a.cite_as).toBe(t[1]);
      expect(a.parity_source.length).toBeGreaterThan(0);
    });
  }
  it('the parity guard drops a fact that is not on the list, undated, or valueless', () => {
    const ok = K.fact('dcpi_markets_build', 3, 'markets', '2026-11-28', 'x');
    expect(K.parityOnly([ok, { ...ok, name: 'dcpi_excess_power_score' }, { ...ok, as_of: null }, { ...ok, value: null },
      { ...ok, source: 'https://evil.example/x' }])).toEqual([ok]);
    expect(K.fact('capacity_auction_price', 3, 'x', '2026-11-28', '')).toBeNull();
    expect(K.fact('demand_mw', 3, 'MW', null, '')).toBeNull();
  });
  it('rank_markets: 12 published rows in, 10 out, and the rest is held back with its count', async () => {
    const r = await served('rank_markets');
    expect(r.structuredContent.answer.rows).toHaveLength(10);
    expect(texts(r)[2]).toContain('markets beyond the top 10 (257)');
  });
  it('grid: the example sentence shape (demand, verdict split, ISO-level time to power, generation queue)', async () => {
    const t = texts(await served('get_grid_intelligence'))[0];
    expect(t).toBe("PJM demand 93,825 MW (EIA hour 2026-11-14 14:00 UTC). DC Hub's Data Center Power Index (DCPI) rates 62 of PJM's 63 markets AVOID and 1 CAUTION (2026-11-28). Typical time to power is about 50 months (ISO-level, filings-derived, not a promise for any site; 2026-11-28). Generation queue 373 GW (2026-11-28).");
  });
  it('queue: ERCOT generation total, DC Hub project rows, ERCOT large load with its date, ISO-level time to power', async () => {
    const t = texts(await served('get_interconnection_queue'))[0];
    expect(t).toContain('ERCOT queued generation 461.4 GW (2026-10-31).');
    expect(t).toContain('ERCOT reports about 474 GW of large load seeking interconnection (June 2026 data, about 90% data centers');
    expect(t).toContain('Typical time to power about 33 months (ISO-level; 2026-11-28).');
  });
  it('energy: state industrial + commercial, footprint average, Henry Hub with its own date', async () => {
    const t = texts(await served('get_energy_prices'))[0];
    expect(t).toContain('Texas industrial electricity averaged 6.99 cents/kWh, commercial 8.96 in September 2026 (EIA monthly; not a data center tariff).');
    expect(t).toContain('ERCOT-footprint all-sector average 7.71 cents/kWh (EIA, 2026-09-30).');
    expect(t).toContain('Henry Hub gas spot $3.12/MMBtu (EIA daily, 2026-11-26).');
  });
  it('execute_plan "which ISO ..." with no geography: all seven ISOs from the published table', async () => {
    const t = texts(await served('execute_plan'))[0];
    expect(t).toMatch(/^Shortest typical time to power: SPP, about 24 months \(ISO-level, 2026-11-28\); then NYISO 31, ERCOT 33, MISO 34, ISO-NE 34, CAISO 40, PJM 50\./);
  });
  it('execute_plan cross-ISO: one older row (CAISO 2026-07-16) carries its own date and the cite takes the newest', async () => {
    const rows = H.FACTS.time_to_power.rows.map((r) => (r.iso === 'CAISO' ? { ...r, as_of: '2026-07-16' } : r));
    facts = { ...H.FACTS, time_to_power: { ...H.FACTS.time_to_power, rows } };
    const r = await served('execute_plan');
    const t = texts(r)[0];
    expect(t).toContain('CAISO 40 (2026-07-16)');
    expect(t).toMatch(/then NYISO 31, ERCOT 33, MISO 34, ISO-NE 34, CAISO 40 \(2026-07-16\), PJM 50\./);
    expect(r.structuredContent.answer.cite_as).toBe('Source: DC Hub (dchub.cloud), as of 2026-11-28');
    expect(r.structuredContent.answer.as_of_oldest).toBe('2026-07-16');
    expect(r.structuredContent.as_of).toBe('2026-11-28');
  });
  it('execute_plan cross-ISO: an older LEAD keeps its date, a trailing row at the cite date prints none', async () => {
    const rows = H.FACTS.time_to_power.rows.map((r) => (r.iso === 'SPP' ? { ...r, as_of: '2026-09-01' } : r));
    facts = { ...H.FACTS, time_to_power: { ...H.FACTS.time_to_power, rows } };
    const r = await served('execute_plan');
    expect(texts(r)[0]).toMatch(/^Shortest typical time to power: SPP, about 24 months \(ISO-level, 2026-09-01\); then NYISO 31, ERCOT 33,/);
    expect(r.structuredContent.answer.cite_as).toBe('Source: DC Hub (dchub.cloud), as of 2026-11-28');
    expect(r.structuredContent.answer.as_of_oldest).toBe('2026-09-01');
  });
  it('citeDay: newest only when every older date is printed in the headline, else the oldest', () => {
    expect(K.citeDay(['2026-11-28', '2026-07-16'], 'CAISO 40 (2026-07-16)')).toBe('2026-11-28');
    expect(K.citeDay(['2026-11-28', '2026-07-16'], 'CAISO 40')).toBe('2026-07-16');
    expect(K.citeDay(['2026-11-28', '2026-10-31', '2026-07-16'], 'x (2026-07-16)')).toBe('2026-07-16');
    expect(K.citeDay(['2026-11-28', '2026-11-28'], '')).toBe('2026-11-28');
    expect(K.citeDay([], 'x')).toBeUndefined();
  });
  it('execute_plan cross-ISO queue ranking: rows dated differently from the (newest) cite date show their own dates', async () => {
    const r = await served('execute_plan', QA, { intent: 'which ISO has the largest interconnection queue' });
    const t = texts(r)[0];
    expect(t).toMatch(/^Largest generation queue: ERCOT, 461 GW \(2026-10-31\); then PJM 373, SPP 120 \(2026-11-01\)\./);
    expect(r.structuredContent.answer.cite_as).toBe('Source: DC Hub (dchub.cloud), as of 2026-11-28');
    expect(r.structuredContent.answer.as_of_oldest).toBe('2026-10-31');
  });
  it('an unmeasured value is named with its reason, never left null', async () => {
    facts = { ...H.FACTS, time_to_power: { rows: [] } };
    const r = await served('get_grid_intelligence', QA, { iso: 'PJM' });
    expect(r.structuredContent.answer.unmeasured.map((u) => u.name)).toContain('iso_typical_time_to_power_months');
    expect(texts(r)[2]).toMatch(/Unmeasured here: iso typical time to power months \(no dated ISO-level figure for PJM was readable\)/);
  });
  it('the facts endpoint missing: today\'s answer stands (no answer object)', async () => {
    facts = null;
    const r = await served('get_grid_intelligence', QA, { iso: 'MISO' });
    expect(r.structuredContent.answer).toBeUndefined();
  });
  it('B2/B3) facts endpoint down: the treatment call keeps its wall AND its relay lanes, and its row still carries the arm', async () => {
    process.env[K.KAF_FLAG] = 'all';
    facts = null; log.track.length = 0;
    const c = keyless({ client_ip: '198.18.120.4' });
    const r = await H.callTool(S, TOOLS, 'get_grid_intelligence', { iso: 'NYISO' }, c);
    await settle();
    expect(r.structuredContent.answer).toBeUndefined();
    const row = log.track.find((x) => x.tool === 'get_grid_intelligence' && x.ip_address === '198.18.120.4');
    expect(row.params[K.KAF_ARM_FIELD]).toBe('treatment');          // intention to treat: tagged though not served
    expect(Object.keys(row.params)[0]).toBe(K.KAF_ARM_FIELD);       // first, so the params clip cannot drop it
    expect(row.status).not.toBe(K.KAF_STATUS);
  });
  it('B3) exclusion from the relay / claim / paid-hit lanes follows the replaced response, not the seat', async () => {
    process.env[K.KAF_FLAG] = 'all';
    const seated = { ...keyless(), _kafSeat: { arm: 'treatment', tool: 'get_grid_intelligence' } };
    expect(S._kafExcludedForTest(seated)).toBe(false);              // a seat alone (a wall may still follow) is not excluded
    const r = { isError: true, content: [{ type: 'text', text: 'wall' }], structuredContent: { preview_is_partial: true, iso: 'PJM' } };
    seated._kafSeat = { ...S._kafSeatFor('get_grid_intelligence', seated), tool: 'get_grid_intelligence' };
    const out = await S._keylessAnswerFirstStep(r, 'get_grid_intelligence', { iso: 'PJM' }, seated);
    expect(out.structuredContent.answer).toBeTruthy();
    expect(S._kafExcludedForTest(seated)).toBe(true);
    const walled = { ...keyless(), _wallStatus: 'anon_hard_wall' };
    walled._kafSeat = { ...S._kafSeatFor('get_grid_intelligence', walled), tool: 'get_grid_intelligence' };
    expect(await S._keylessAnswerFirstStep(r, 'get_grid_intelligence', { iso: 'PJM' }, walled)).toBe(r);
    expect(S._kafExcludedForTest(walled)).toBe(false);
  });
  it('B2) holdout and treatment rows are tagged in both arms whether or not an answer was built', async () => {
    process.env[K.KAF_FLAG] = 'holdout';
    const tIp = ipIn('treatment', '198.18.121'); const hIp = ipIn('holdout', '198.18.122');
    for (const f of [null, H.FACTS]) {
      facts = f; S._kafFactsMemoForTest.clear(); log.track.length = 0;
      await H.callTool(S, TOOLS, 'rank_markets', { criteria: 'ai_ready' }, keyless({ client_ip: tIp }));
      await H.callTool(S, TOOLS, 'rank_markets', { criteria: 'ai_ready' }, keyless({ client_ip: hIp }));
      await settle();
      const rows = log.track.filter((x) => x.tool === 'rank_markets');
      expect(rows.find((x) => x.ip_address === tIp).params[K.KAF_ARM_FIELD], String(!!f)).toBe('treatment');
      expect(rows.find((x) => x.ip_address === hIp).params[K.KAF_ARM_FIELD], String(!!f)).toBe('holdout');
      expect(rows.find((x) => x.ip_address === tIp).status === K.KAF_STATUS, String(!!f)).toBe(!!f);
    }
  });
  it('a failed facts read is remembered briefly: an outage costs one wait per query, not one per call', async () => {
    process.env[K.KAF_FLAG] = 'all';
    facts = null; S._kafFactsMemoForTest.clear();
    const q = { iso: 'CAISO' };
    log.urls.length = 0;
    expect(await S._kafFacts(q)).toBeNull();
    expect(await S._kafFacts(q)).toBeNull();
    expect(log.urls.filter((u) => u.startsWith(K.KAF_FACTS_PATH)).length).toBe(1);
    facts = H.FACTS;
    expect(await S._kafFacts(q, Date.now() + S.KAF_FACTS_FAIL_TTL_MS + 1)).toBeTruthy();
  });
});

describe('E/F) frozen profiles, Grok and the power timeline do not move', () => {
  it('no seat on any profile, on Grok, on a clean platform, a loopback step or a keyed call', () => {
    process.env[K.KAF_FLAG] = 'all';
    const base = keyless(QA);
    for (const over of [{ profile: 'chatgpt_directory' }, { profile: 'claude_directory' }, { profile: 'core_profile' }, { profile: 'grok' },
      { platform: 'grok' }, { platform: 'chatgpt' }, { loopback_step: true }, { api_key: 'dch_x' }, { legacy_wall_copy: true }]) {
      for (const t of K.KAF_TOOLS) expect(S._kafSeatFor(t, { ...base, ...over }), JSON.stringify(over) + t).toBeNull();
    }
    expect(S._kafSeatFor('get_grid_intelligence', base)).toMatchObject({ arm: 'qa' });
  });
  it('a /mcp/claude-profile call answers the same with the flag on as off', async () => {
    const run = async (flag, i) => { if (flag) process.env[K.KAF_FLAG] = flag; else delete process.env[K.KAF_FLAG];
      const r = await H.callTool(S, TOOLS, 'get_grid_intelligence', { iso: 'PJM' }, H.seat(400 + i, { ...QA, profile: 'claude_directory', session_id: 'sess-kaf-claude-' + i }));
      return H.normalize(r); };
    // a fresh caller each run: a second call from the same caller meets a different wall copy on any build
    expect(await run('all', 1)).toBe(await run(null, 2));
  });
  it('F) get_power_availability_timeline keyless: not in the tier, no year-1/2 MW figure, same answer flag on and off', async () => {
    expect(K.KAF_TOOLS).not.toContain('get_power_availability_timeline');
    expect(S._kafSeatFor('get_power_availability_timeline', H.seat(449), { [K.KAF_FLAG]: 'all' })).toBeNull();
    const run = async (flag, i) => { if (flag) process.env[K.KAF_FLAG] = flag; else delete process.env[K.KAF_FLAG];
      return H.normalize(await H.callTool(S, TOOLS, 'get_power_availability_timeline', { state: 'OH' }, H.seat(450 + i, { session_id: 'sess-kaf-tl-' + i }))); };
    const off = await run(null, 1); const on = await run('all', 2);
    expect(on).toBe(off);
    expect(on).not.toMatch(/answer_first|"answer":/);
    expect(on).not.toMatch(/year[_ -]?[12][^\n]{0,40}?\d[\d,.]*\s*MW/i);   // no near-term MW figure keyless
    for (const k of ['get_refined_queue', 'get_pipeline', 'get_water_risk']) expect(K.KAF_TOOLS).not.toContain(k);
  });
});

describe('stages, arms, rows; no repeat cache', () => {
  it('qa stage: an ordinary keyless caller keeps today\'s answer', async () => {
    process.env[K.KAF_FLAG] = 'qa';
    const r = await H.callTool(S, TOOLS, 'get_grid_intelligence', { iso: 'PJM' }, keyless({ client_ip: '198.18.95.7' }));
    expect(r.structuredContent.answer).toBeUndefined();
  });
  it('holdout stage: treatment is served and its row says keyless_answer_first; holdout keeps today\'s answer, row tagged', async () => {
    process.env[K.KAF_FLAG] = 'holdout';
    const tIp = ipIn('treatment', '198.18.96'); const hIp = ipIn('holdout', '198.18.97');
    log.track.length = 0;
    const rt = await H.callTool(S, TOOLS, 'get_interconnection_queue', { iso: 'ERCOT' }, keyless({ client_ip: tIp }));
    const rh = await H.callTool(S, TOOLS, 'get_interconnection_queue', { iso: 'ERCOT' }, keyless({ client_ip: hIp }));
    await settle();
    expect(rt.structuredContent.answer).toBeTruthy();
    expect(rh.structuredContent.answer).toBeUndefined();
    const rows = log.track.filter((x) => x.tool === 'get_interconnection_queue');
    const tr = rows.find((x) => x.ip_address === tIp); const hr = rows.find((x) => x.ip_address === hIp);
    expect(tr.status).toBe(K.KAF_STATUS);
    expect(tr.params[K.KAF_ARM_FIELD]).toBe('treatment');
    expect(hr.status).not.toBe(K.KAF_STATUS);
    expect(hr.params[K.KAF_ARM_FIELD]).toBe('holdout');
  });
  it('the holdout split is the shared 50/50 assignment', () => {
    let t = 0; for (let i = 0; i < 2000; i++) if (armFor('ip-' + i, K.KAF_TEST) === 'treatment') t += 1;
    expect(t).toBeGreaterThan(900); expect(t).toBeLessThan(1100);
  });
  it('all stage: every eligible keyless caller is served; descriptions switch to the plan section 2.3 text', () => {
    process.env[K.KAF_FLAG] = 'all';
    expect(S._kafSeatFor('rank_markets', keyless({ client_ip: ipIn('holdout', '198.18.98') }))).toMatchObject({ arm: 'treatment' });
    const d = H.descriptions(S);
    expect(d.get_grid_intelligence).toContain("Without a key you get a dated answer: current demand, the ISO's DCPI verdict split, its ISO-level typical time to power and its generation queue, each with as_of; detail rows are listed as held back. DCHUB_API_KEY is optional.");
    expect(d.get_interconnection_queue).toContain(K.DESC_QUEUE_NEW);
    expect(d.get_interconnection_queue).not.toContain(K.DESC_QUEUE_OLD);
    expect(d.get_energy_prices).toContain(K.DESC_ENERGY_ADD);
    expect(d.rank_markets).toBe(BASELINE.descriptions.rank_markets);
    expect(d.execute_plan).toBe(BASELINE.descriptions.execute_plan);
    for (const k of ['get_grid_intelligence', 'get_interconnection_queue', 'get_energy_prices']) {
      expect(d[k]).not.toMatch(/\bfree\b/);
      expect(d[k], k).toMatch(/DCHUB_API_KEY is optional/);
    }
  });
  it('all stage: the WIRE tools/list (list-slim) still carries each access sentence, and energy drops its stale line', () => {
    // Live 2026-11-29: get_energy_prices registered the sentence but slimDescription filled in order to 1,300 chars
    // and cut it, so bare /mcp never said what a keyless caller gets.
    process.env[K.KAF_FLAG] = 'all';
    const d = H.descriptions(S);
    expect(d.get_energy_prices).not.toContain(K.DESC_ENERGY_OLD.trim());
    for (const k of ['get_grid_intelligence', 'get_interconnection_queue', 'get_energy_prices']) {
      const wire = slimTool({ name: k, description: d[k] }).description;
      expect(wire.length, k).toBeLessThanOrEqual(SLIM_DESC_MAX);
      expect(wire, k).toMatch(/Without a key you get /);
      expect(wire, k).toMatch(/DCHUB_API_KEY is optional/);
    }
    expect(slimTool({ name: 'get_energy_prices', description: d.get_energy_prices }).description).toContain(K.DESC_ENERGY_ADD);
  });
  it('no repeat cache: the same call four times runs the tool each time and is logged keyless_answer_first each time', async () => {
    process.env[K.KAF_FLAG] = 'qa';
    const s = keyless({ ...QA, client_ip: '198.18.99.9' });
    log.track.length = 0; log.urls.length = 0;
    for (let i = 0; i < 4; i++) await H.callTool(S, TOOLS, 'get_grid_intelligence', { iso: 'NYISO' }, { ...s });
    await settle();
    expect(log.urls.filter((u) => u.startsWith('/api/v1/grid/intelligence/')).length).toBe(4);   // the tool ran 4 times
    const rows = log.track.filter((x) => x.tool === 'get_grid_intelligence');
    expect(rows.map((x) => x.status)).toEqual(Array(4).fill(K.KAF_STATUS));
    expect(Object.keys(K).filter((k) => /repeat/i.test(k))).toEqual([]);
  });
  it('a cap that blocks (anon_hard_wall) or a full answer is never replaced', () => {
    const partial = { isError: true, structuredContent: { preview_is_partial: true } };
    expect(K.replaceable('get_grid_intelligence', partial, 'anon_hard_wall')).toBe(false);
    expect(K.replaceable('get_grid_intelligence', partial, 'credits_full')).toBe(false);
    expect(K.replaceable('get_grid_intelligence', partial, 'trial_used')).toBe(true);
    expect(K.replaceable('get_grid_intelligence', { isError: true, structuredContent: { error: 'x' } }, 'ok')).toBe(false);
    expect(K.replaceable('get_grid_intelligence', { structuredContent: { ok: true } }, 'ok')).toBe(false);
  });
  it('a blocked or hard-walled caller is never served an answer (the gate runs first)', async () => {
    process.env[K.KAF_FLAG] = 'all';
    const base = keyless({ client_ip: '198.18.123.5' });
    const seat = { ...S._kafSeatFor('get_grid_intelligence', base), tool: 'get_grid_intelligence' };
    const r = { isError: true, content: [{ type: 'text', text: 'wall' }], structuredContent: { preview_is_partial: true } };
    for (const st of ['blocked_scraper', 'anon_hard_wall']) {
      const blocked = { ...base, _kafSeat: seat, _wallStatus: st };
      expect(await S._keylessAnswerFirstStep(r, 'get_grid_intelligence', { iso: 'PJM' }, blocked), st).toBe(r);
      expect(blocked._kafServed, st).not.toBe(true);
    }
  });
  it('B1) a keyless plan with an answer keeps every step and LEADS with the parity headline; only a plan with no answer is replaced', () => {
    const plan = { content: [{ type: 'text', text: 'ERCOT large-load interconnection: 474 GW queued; fiber and water below.' },
      { type: 'text', text: '{"executed":[1,2,3]}' }, { type: 'text', text: 'Cite as: DC Hub' }],
      structuredContent: { ok: true, intent: 'how soon can a 100 MW load get power in ERCOT, with fiber and water risk',
        executed: [{ tool: 'get_grid_intelligence' }, { tool: 'get_fiber_intel' }, { tool: 'get_water_risk' }], answer_guide: 'DATED.' } };
    const args = { intent: plan.structuredContent.intent };
    expect(K.replaceable('execute_plan', plan, 'ok')).toBe(true);
    const out = K.answerFirstResult('execute_plan', args, plan, H.FACTS);
    expect(out.content.length).toBe(plan.content.length + 2);
    expect(out.content.slice(2)).toEqual(plan.content);                // every block kept, in order
    expect(out.content[0].text).toMatch(/ERCOT/);
    expect(out.content[1].text).toMatch(/^Source: DC Hub \(dchub\.cloud\), as of \d{4}-\d{2}-\d{2}$/);
    expect(out.structuredContent.executed).toEqual(plan.structuredContent.executed);
    expect(out.structuredContent.answer_guide).toBe('DATED.');
    expect(out.structuredContent.answer.facts.length).toBeGreaterThan(0);
    expect(out.structuredContent.answer_first.mode).toBe('lead');
    const nodata = { content: [{ type: 'text', text: 'x' }], structuredContent: { ok: true, answer_guide: 'NO DATA: no step returned data in this run.' } };
    expect(K.planHasNoAnswer(nodata)).toBe(true);
    expect(K.answerFirstResult('execute_plan', args, nodata, H.FACTS).structuredContent.answer_first.mode).toBe('answer');
    expect(K.planHasNoAnswer(plan)).toBe(false);
  });
  it('B2) a plan whose own builder answered the ask (intent_answer kind + headline) keeps its lead; no parity lead over it', () => {
    const fuelHead = 'PJM active interconnection queue by fuel, in requests (PJM queue file, as of 2026-11-29): Solar 446, Storage 351.';
    const plan = { content: [{ type: 'text', text: fuelHead }, { type: 'text', text: '{"executed":[1,2]}' }],
      structuredContent: { ok: true, intent: 'PJM interconnection queue by fuel', intent_class: 'interconnection_queue',
        intent_answer: { kind: 'queue_by_fuel', headline: fuelHead }, executed: [{ tool: 'get_refined_queue' }], answer_guide: 'DATED.' } };
    const args = { intent: plan.structuredContent.intent };
    expect(K.factsQuery('execute_plan', args)).toEqual({ iso: 'PJM' });   // the facts DO answer the ISO, so only the new rule holds it back
    expect(K.planHasOwnAnswer(plan)).toBe(true);
    expect(K.answerFirstResult('execute_plan', args, plan, H.FACTS)).toBeNull();
    // A generic plan (no kind, or a kind with no headline) still gets the parity lead.
    for (const ia of [undefined, { headline: 'x' }, { kind: 'queue_by_fuel', headline: '' }]) {
      const g = { ...plan, structuredContent: { ...plan.structuredContent, intent_answer: ia } };
      expect(K.planHasOwnAnswer(g), JSON.stringify(ia)).toBe(false);
      expect(K.answerFirstResult('execute_plan', args, g, H.FACTS).structuredContent.answer_first.mode, JSON.stringify(ia)).toBe('lead');
    }
    // Other tools are unaffected by an intent_answer key.
    expect(K.planHasOwnAnswer({ structuredContent: {} })).toBe(false);
  });
  it('B2b) a plan headline that only says the figure is withheld / not measurable does not hold the lead (live 2026-11-29)', () => {
    const held = 'Time to power for no geography bound is not measurable from this run. Time to power is withheld at this access level.';
    const plan = { content: [{ type: 'text', text: held }, { type: 'text', text: '{"executed":[1,2]}' }],
      structuredContent: { ok: true, intent: 'which ISO has the shortest time-to-power right now', intent_class: 'power_timing',
        intent_answer: { kind: 'power_timing', headline: held }, executed: [{ tool: 'get_grid_intelligence' }], answer_guide: 'DATED.' } };
    const args = { intent: plan.structuredContent.intent };
    expect(K.factsQuery('execute_plan', args)).toEqual({ all_isos: 1 });
    expect(K.planHasOwnAnswer(plan)).toBe(false);
    const out = K.answerFirstResult('execute_plan', args, plan, H.FACTS);
    expect(out.structuredContent.answer_first.mode).toBe('lead');
    expect(out.content[0].text).toMatch(/time to power/i);
    expect(out.content[0].text).not.toMatch(/withheld at this access level/);
    // A headline that states a figure keeps the lead even when it also names a withheld field; dates are not figures.
    for (const h of ['Generation queue 185.5 GW (as of 2026-11-29); per-ISO headroom withheld.',
      'PJM typical time to power about 50 months; site detail withheld.']) {
      const g = { ...plan, structuredContent: { ...plan.structuredContent, intent_answer: { kind: 'power_timing', headline: h } } };
      expect(K.planHasOwnAnswer(g), h).toBe(true);
    }
    expect(K.headlineIsHeldOnly('Time to power is withheld at this access level (as of 2026-11-29).')).toBe(true);
    expect(K.headlineIsHeldOnly('PJM queue by fuel: Solar 446.')).toBe(false);
  });
  it('B2c) Ohio 100 MW (live 2026-11-30): a plan-bound ISO seats the facts, and a withheld first sentence does not hold the lead', () => {
    const ohio = 'Time to 100 MW of power for PJM (ISO): no time-to-power figure in this read. Time to power is withheld at this access level. '
      + 'OH: 175 active generation requests located in the state (PJM queue rows) (DC Hub derived from ISO queues, as of 2026-11-29; '
      + 'congestion context, not a time to power). OH-wide supply signals, not a time to power for a specific load.';
    const sc = { ok: true, intent: 'how soon can a 100 MW load get power in Ohio', intent_class: 'capacity_search',
      fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-11-29\nENTITY: PJM (ISO)',
      intent_answer: { kind: 'power_timing', requested_mw: 100, geography: 'PJM (ISO)', headline: ohio },
      executed: [{ tool: 'get_power_availability_timeline' }], answer_guide: 'DATED.' };
    const plan = { content: [{ type: 'text', text: ohio }, { type: 'text', text: '{"executed":[1]}' }], structuredContent: sc };
    const args = { intent: sc.intent };
    // The args name no ISO; the plan's own bound ISO does.
    expect(K.factsQuery('execute_plan', args)).toBeNull();
    expect(K.factsQuery('execute_plan', args, sc)).toEqual({ iso: 'PJM' });
    expect(K.planBoundIso({ ...sc, intent_answer: { ...sc.intent_answer, geography: undefined } })).toBe('PJM');   // fact_header fallback
    for (const g of ['PJM/MISO (ISO)', 'Columbus (market)', 'OH (state)']) {
      expect(K.planBoundIso({ intent_answer: { geography: g } }), g).toBeNull();
    }
    expect(K.headlineIsHeldOnly(ohio, 100)).toBe(true);
    expect(K.planHasOwnAnswer(plan)).toBe(false);
    const out = K.answerFirstResult('execute_plan', args, plan, H.FACTS);
    expect(out.structuredContent.answer_first.mode).toBe('lead');
    expect(out.content[0].text).not.toMatch(/withheld|no time-to-power figure/i);
    expect(out.content[0].text).toMatch(/PJM/);
    expect(out.content[0].text).toMatch(/\d/);
    expect(out.content.slice(2).map((c) => c.text)).toContain(ohio);   // the plan's own blocks still follow, every one
    // A first sentence with its own figure or a DCPI verdict keeps the lead; the asked MW alone is not a figure.
    for (const h of ['Time to 100 MW of power for PJM (ISO): PJM average time-to-power 50 months (avg_time_to_power_months). Site detail withheld.',
      'Time to 100 MW of power near Dallas (ERCOT), DCPI verdict CAUTION: Time to power is withheld at this access level.']) {
      expect(K.headlineIsHeldOnly(h, 100), h).toBe(false);
      expect(K.planHasOwnAnswer({ structuredContent: { ...sc, intent_answer: { ...sc.intent_answer, headline: h } } }), h).toBe(true);
    }
    expect(K.headlineIsHeldOnly('Time to 250 MW of power for PJM (ISO): no time-to-power figure in this read.', 100)).toBe(false);
  });
  it('B2c) server step: the plan-bound ISO reaches _keylessAnswerFirstStep, so the Ohio plan gets the dated PJM lead', async () => {
    process.env[K.KAF_FLAG] = 'all';
    const ohio = 'Time to 100 MW of power for PJM (ISO): no time-to-power figure in this read. Time to power is withheld at this access level.';
    const r = { content: [{ type: 'text', text: ohio }], structuredContent: { ok: true, intent: 'how soon can a 100 MW load get power in Ohio',
      fact_header: 'SOURCE: DC Hub (dchub.cloud)\nENTITY: PJM (ISO)', answer_guide: 'DATED.',
      intent_answer: { kind: 'power_timing', requested_mw: 100, geography: 'PJM (ISO)', headline: ohio } } };
    const c = keyless();
    c._kafSeat = { ...S._kafSeatFor('execute_plan', c), tool: 'execute_plan' };
    const out = await S._keylessAnswerFirstStep(r, 'execute_plan', { intent: r.structuredContent.intent }, c);
    expect(out).not.toBe(r);
    expect(out.structuredContent.answer_first.mode).toBe('lead');
    expect(out.content[0].text).not.toMatch(/withheld/i);
    expect(out.content.map((x) => x.text)).toContain(ohio);
  });
  it('B2d) Grok Ohio phrasings (live 2026-11-30): a time-to-power ask whose headline says time to power is not established does not hold the lead', () => {
    const lives = [
      ['how long to get power for a data center in Ohio', 'OH. Data centers: 3 facilities in OH in this read (the total matching was not served), e.g. SB Energy PORTS-Pike Technology Campus, CyrusOne Cincinnati, OH, CIN2 (DC Hub, row as_of 2026-11-27). Power: OH firm-supply MW (EIA-860M) withheld at this access level. Not established: Time to power is withheld at this access level.'],
      ['100 MW data center in Ohio, when can I get power', 'OH. Data centers: 3 facilities in OH in this read (the total matching was not served), e.g. SB Energy PORTS-Pike Technology Campus (DC Hub, row as_of 2026-11-27). Power: PJM queue (OH): 175 active requests (as of 2026-11-29). Not established: Time to power is withheld at this access level.'],
    ];
    for (const [intent, head] of lives) {
      const sc = { ok: true, intent, intent_class: 'dc_power_place', fact_header: 'SOURCE: DC Hub (dchub.cloud) | AS_OF: 2026-11-27\nENTITY: PJM (ISO)',
        intent_answer: { kind: 'cross_domain', geography: 'OH', headline: head }, answer_guide: 'DATED.' };
      const plan = { content: [{ type: 'text', text: head }, { type: 'text', text: '{"executed":[1]}' }], structuredContent: sc };
      const args = { intent };
      expect(K.headlineIsHeldOnly(head), intent).toBe(false);          // the counts are figures: the #1883 rule alone keeps it
      expect(K.ttpAskUnanswered(intent, head), intent).toBe(true);
      expect(K.planHasOwnAnswer(plan, args), intent).toBe(false);
      expect(K.factsQuery('execute_plan', args, sc), intent).toEqual({ iso: 'PJM' });
      const out = K.answerFirstResult('execute_plan', args, plan, H.FACTS);
      expect(out.structuredContent.answer_first.mode, intent).toBe('lead');
      expect(out.content[0].text, intent).not.toMatch(/withheld|not established/i);
      expect(out.content[0].text, intent).toMatch(/PJM/);
      expect(out.content.map((c) => c.text), intent).toContain(head);   // the plan's own blocks still follow
    }
    const head = lives[1][1];
    // Not a time-to-power ask: the plan's own headline keeps its lead (#1873).
    expect(K.ttpAskUnanswered('PJM interconnection queue by fuel', head)).toBe(false);
    expect(K.planHasOwnAnswer({ structuredContent: { intent: 'data centers in Ohio', intent_answer: { kind: 'cross_domain', headline: head } } })).toBe(true);
    // A headline that states a time to power holds, whatever else it says is withheld.
    for (const h of ['Time to power in PJM is about 50 months (avg_time_to_power_months). Not established: site timing is withheld.',
      'Estimated time-to-power 36-48 months. Time to power is withheld for the site.']) {
      expect(K.ttpAskUnanswered('how long to get power in Ohio', h), h).toBe(false);
    }
    for (const ask of ['Ohio 100 MW energization date', 'time to power in Ohio', 'how soon can we get power in Ohio']) {
      expect(K.ttpAskUnanswered(ask, head), ask).toBe(true);
    }
    // The call's own args carry the ask when the plan's structuredContent has no intent field.
    const noIntent = { content: [{ type: 'text', text: head }], structuredContent: { ok: true, answer_guide: 'DATED.',
      fact_header: 'ENTITY: PJM (ISO)', intent_answer: { kind: 'cross_domain', geography: 'OH', headline: head } } };
    expect(K.answerFirstResult('execute_plan', { intent: lives[1][0] }, noIntent, H.FACTS).structuredContent.answer_first.mode).toBe('lead');
    // The intent falls back to structuredContent.intent when args are not passed.
    expect(K.planHasOwnAnswer({ structuredContent: { intent: lives[0][0], intent_answer: { kind: 'cross_domain', headline: lives[0][1] } } })).toBe(false);
  });
  it('B2e) a lead that states the ISO time to power takes "time to power" off the Withheld here line and licence_unlocks (live Ohio 2026-11-30)', () => {
    // Live /mcp/grok "how long to get power for a data center in Ohio": lead "Typical time to power is about 50 months",
    // next block "Withheld here: data, max ttp months, time to power, results, constraint coverage and timeline."
    // The line as it reads once the other items name what is held (lib/withheld-copy.mjs WITHHELD_LABELS).
    const unlocks = ['the rows past this preview', 'time to power', 'yearly MW in the power timeline'];
    const held = 'Withheld here: the rows past this preview, time to power in months and yearly MW in the power timeline.';  // 12-08 3c noun
    const tail = 'See the full answer: https://dchub.cloud/u/9uwc5n\n\n3 of 5 matching rows shown (preview), in OH.';
    const sc = { ok: true, intent: 'how long to get power for a data center in Ohio', answer_guide: 'DATED.',
      fact_header: 'SOURCE: DC Hub (dchub.cloud)\nENTITY: PJM (ISO)',
      executed: [{ tool: 'search_facilities', args: { state: 'OH' } }, { tool: 'get_refined_queue', args: { state: 'OH', iso: 'PJM' } },
        { tool: 'get_power_availability_timeline', args: { state: 'OH' } }],
      provenance: { preview: { withheld_fields: ['data', 'max_ttp_months', 'estimated_ttp_months', 'results', 'constraint_coverage', 'timeline'] } },
      licence: { current_tier: 'anonymous', licence_unlocks: unlocks.slice() } };
    const json = JSON.stringify({ licence: sc.licence, executed: [1] });
    const plan = { content: [{ type: 'text', text: held + '\n' + tail }, { type: 'text', text: json }, { type: 'text', text: 'For your human: x' }], structuredContent: sc };
    const out = K.answerFirstResult('execute_plan', { intent: sc.intent }, plan, H.FACTS);
    expect(out.structuredContent.answer_first.mode).toBe('lead');
    expect(out.content[0].text).toMatch(/Typical time to power is about \d+ months/);
    const texts2 = out.content.map((c) => c.text);
    expect(texts2).toContain('Withheld here: the rows past this preview and yearly MW in the power timeline.\n' + tail);
    expect(texts2.join('\n')).not.toMatch(/Withheld here:[^\n]*time to power/);
    expect(out.structuredContent.licence.licence_unlocks).toEqual(['the rows past this preview', 'yearly MW in the power timeline']);
    expect(JSON.parse(texts2[3]).licence.licence_unlocks).not.toContain('time to power');
    expect(texts2[4]).toBe('For your human: x');
    expect(plan.structuredContent.licence.licence_unlocks).toEqual(unlocks);   // the input is not mutated
    // Time to power the only held field: the label line goes, the link stays.
    const only = { content: [{ type: 'text', text: 'Withheld here: time to power in months.\n' + tail }],
      structuredContent: { ...sc, licence: { licence_unlocks: ['estimated_ttp_months'] } } };
    const o2 = K.answerFirstResult('execute_plan', { intent: sc.intent }, only, H.FACTS);
    expect(o2.content.map((c) => c.text)).toContain(tail);
    expect(o2.structuredContent.licence.licence_unlocks).toEqual([]);
    // No ISO time to power in the lead: the line and the licence stay as they were.
    const noTtp = K.answerFirstResult('execute_plan', { intent: sc.intent }, plan, { ...H.FACTS, time_to_power: { rows: [] } });
    expect(noTtp).toBeTruthy();
    {
      expect(noTtp.content.map((c) => c.text)).toContain(held + '\n' + tail);
      expect(noTtp.structuredContent.licence.licence_unlocks).toEqual(unlocks);
    }
    // A state or site time_to_power_months behind the same label is not the figure the lead states: nothing changes.
    for (const wf of [['data', 'estimated_ttp_months', 'time_to_power_months'], ['data', 'time_to_power_months'], null]) {
      const p2 = { ...plan, structuredContent: { ...sc, provenance: wf ? { preview: { withheld_fields: wf } } : undefined } };
      const o3 = K.answerFirstResult('execute_plan', { intent: sc.intent }, p2, H.FACTS);
      expect(o3.content.map((c) => c.text), JSON.stringify(wf)).toContain(held + '\n' + tail);
      expect(o3.structuredContent.licence.licence_unlocks, JSON.stringify(wf)).toEqual(unlocks);
    }
    // A queue step that ran for another ISO, a union, or no ISO holds figures the PJM lead does not state.
    for (const qa of [{ state: 'OH', iso: 'MISO' }, { iso: 'PJM,MISO' }, { state: 'OH' }, null]) {
      // null: no queue step ran at all, so nothing says the held figure is the ISO table value.
      const ex = qa ? [{ tool: 'get_refined_queue', args: qa }] : [{ tool: 'get_power_availability_timeline', args: { state: 'OH' } }];
      const p4 = { ...plan, structuredContent: { ...sc, executed: ex } };
      const o4 = K.answerFirstResult('execute_plan', { intent: sc.intent }, p4, H.FACTS);
      expect(o4.content.map((c) => c.text), JSON.stringify(qa)).toContain(held + '\n' + tail);
    }
    // A line that is not exactly the licence list is left alone.
    const other = { ...plan, content: [{ type: 'text', text: 'Withheld here: time to power and rows.\n' + tail }] };
    expect(K.answerFirstResult('execute_plan', { intent: sc.intent }, other, H.FACTS).content.map((c) => c.text))
      .toContain('Withheld here: time to power and rows.\n' + tail);
  });
  it('rank_markets criteria the DCPI table does not answer keep today\'s path', () => {
    expect(K.factsQuery('rank_markets', { criteria: 'cheapest_power' })).toBeNull();
    expect(K.factsQuery('execute_plan', { intent: 'tax incentives for data centers in Ohio' })).toBeNull();
    expect(K.factsQuery('execute_plan', { intent: 'which ISO has the shortest time-to-power', state: 'TX' })).toBeNull();
    expect(K.factsQuery('execute_plan', { intent: 'how soon can 100 MW get power in ERCOT' })).toEqual({ iso: 'ERCOT' });
  });
});

describe('DCPI hold #117162 (ERCOT, MISO, AZ)', () => {
  const HELD_FACTS = () => ({ ...H.FACTS,
    dcpi_verdicts: { ...H.FACTS.dcpi_verdicts,
      by_iso: { ...H.FACTS.dcpi_verdicts.by_iso, ERCOT: { markets: 30, BUILD: 29, CAUTION: 1, AVOID: 0 }, MISO: { markets: 40, BUILD: 9, CAUTION: 20, AVOID: 11 } } },
    top_composite: { as_of: '2026-11-28', rows: [
      { market: 'Dallas', slug: 'dallas', iso: 'ERCOT', verdict: 'BUILD', composite: 97.7, as_of: '2026-11-28' },
      { market: 'Phoenix', slug: 'phoenix', iso: 'WECC', verdict: 'BUILD', composite: 96.6, as_of: '2026-11-28' },
      { market: 'Chicago', slug: 'chicago', iso: 'MISO', verdict: 'BUILD', composite: 95.5, as_of: '2026-11-28' },
      ...H.FACTS.top_composite.rows] } });
  const HELD_RE = /\b(Dallas|Phoenix|Chicago|97\.7|96\.6|95\.5)\b/;
  it('no ERCOT, AZ or MISO DCPI value appears keyless', async () => {
    facts = HELD_FACTS();
    const calls = [['get_grid_intelligence', { iso: 'ERCOT' }], ['get_grid_intelligence', { iso: 'MISO' }],
      ['get_interconnection_queue', { iso: 'ERCOT' }], ['get_energy_prices', { iso: 'ERCOT', state: 'TX' }],
      ['rank_markets', { criteria: 'ai_ready' }], ['rank_markets', { criteria: 'ai_ready', iso: 'ERCOT' }],
      ['execute_plan', { intent: 'which ISO has the shortest time-to-power right now' }],
      ['execute_plan', { intent: 'how soon can a 100 MW load get power in ERCOT' }]];
    let answered = 0;
    for (const [name, args] of calls) {
      const r = await served(name, QA, args);
      const a = r.structuredContent && r.structuredContent.answer;
      if (!a) continue;
      answered += 1;
      const label = name + ' ' + JSON.stringify(args);
      for (const f of a.facts) if (/^dcpi_/.test(f.name)) expect(['ERCOT', 'MISO'], label + ' ' + f.name).not.toContain(f.iso);
      for (const row of (a.rows || []).filter((x) => 'composite' in x || 'verdict' in x)) expect(K.dcpiHeld(row), label + ' ' + row.market).toBe(false);
      const t = texts(r).join(' ');
      expect(t, label).not.toMatch(HELD_RE);
      expect(t, label).not.toMatch(/\b(ERCOT|MISO)'s \d+ markets\b|of them are in (ERCOT|MISO)\b/);
      if (/\b(ERCOT|MISO)\b/.test(JSON.stringify(args))) expect(a.headline, label).not.toMatch(/DCPI|BUILD|CAUTION|AVOID|score/);
    }
    expect(answered).toBeGreaterThanOrEqual(6);
  });
  it('rank_markets keyless top 10 skips held markets and still fills from the rest', async () => {
    facts = HELD_FACTS();
    const a = (await served('rank_markets')).structuredContent.answer;
    expect(a.rows.map((x) => x.market)).toEqual(H.FACTS.top_composite.rows.slice(0, 10).map((x) => x.market));
    expect(a.headline).not.toMatch(/of them are in ERCOT/);
  });
  it('a held ISO still gets its non-DCPI parity facts (demand, queue, ISO-level time to power)', async () => {
    facts = HELD_FACTS();
    const t = texts(await served('get_grid_intelligence', QA, { iso: 'ERCOT' }))[0];
    expect(t).toMatch(/Typical time to power is about 33 months/);
    expect(t).toMatch(/Generation queue 461 GW \(2026-10-31\)/);
  });
  it('dcpiHeld: ERCOT, MISO, AZ and Arizona places; not PJM, SPP or a plain market', () => {
    for (const x of [{ iso: 'ERCOT' }, { iso: 'miso' }, { state: 'AZ' }, { market: 'Phoenix' }, { slug: 'phoenix' }, { slug: 'goodyear-az' }])
      expect(K.dcpiHeld(x), JSON.stringify(x)).toBe(true);
    for (const x of [{ iso: 'PJM' }, { iso: 'SPP' }, { market: 'Ashburn', slug: 'northern-virginia' }, {}])
      expect(K.dcpiHeld(x), JSON.stringify(x)).toBe(false);
  });
});
