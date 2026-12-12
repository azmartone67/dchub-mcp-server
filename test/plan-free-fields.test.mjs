// plan-free-fields.test.mjs — QA B P1 (2026-10-19), owner rule 2026-10-10.
//
// QA: "Anonymous find_sites and canvas responses carry _required_tier 'pro' and *_total_in_pro fields.
// That names a plan to agents." The trimmers mark what they withheld with names that carry a plan, and the
// server reads those names internally, so the rewrite is the LAST step (lib/plan-free-fields.mjs):
//   _<k>_in_pro -> _<k>_withheld, _<k>_total_in_pro -> _<k>_total_available, plan-only keys dropped.
//
// This test reads the FINAL serialised result (content JSON + structuredContent) of the real registered
// handlers, and proves it is not vacuous: the same fixture run with the step switched off carries the
// plan-naming keys, so a green here means the step removed them.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { planFreeFieldsStep, planFreeValue, PLAN_FREE_FIELD_TOOLS } from '../lib/plan-free-fields.mjs';


// This file reads execute_plan step bodies and envelope keys, so it runs the full answer (what detail:"full" returns).
// The compact default is covered by test/plan-compact-1117 and, through the real handler, test/plan-fact-header.
const _compactWas = process.env.DCHUB_PLAN_COMPACT;
beforeAll(() => { process.env.DCHUB_PLAN_COMPACT = '0'; });
afterAll(() => { if (_compactWas === undefined) delete process.env.DCHUB_PLAN_COMPACT; else process.env.DCHUB_PLAN_COMPACT = _compactWas; });

const BAD_KEY = /(^|_)pro(_|$)|_in_developer$|required_tier$|_unlocks_at$/i;
function badKeys(v, path = '', out = []) {
  if (Array.isArray(v)) v.forEach((x, i) => badKeys(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) { if (BAD_KEY.test(k)) out.push(`${path}.${k}`); badKeys(x, `${path}.${k}`, out); }
  }
  return out;
}
// every JSON the result serialises: structuredContent and each JSON text block (and a raw-text token check)
function offenders(r) {
  const out = badKeys(r.structuredContent || {}, 'sc');
  (r.content || []).forEach((c, i) => {
    const t = c && c.text; if (typeof t !== 'string') return;
    try { out.push(...badKeys(JSON.parse(t), `content${i}`)); } catch { /* prose block */ }
    if (/_(total_)?in_pro\b|required_tier|_total_unlocks_at/.test(t)) out.push(`content${i}(raw)`);
  });
  return out;
}
const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };

// Shapes copied from the live anonymous execute_plan / find_sites / canvas answers of 2026-10-19.
const LIVE_SHAPED = () => {
  const sc = {
    candidates: [{ site_ref: 'a', anchor: { type: 'substation', kv_band: '230-344 kV' } }],
    _candidates_total_in_pro: 10, _locked_fields: ['anchor.name'], _required_tier: 'pro',
    ranking: { _is_headroom_in_pro: true, order: 'x' },
    inputs: { _max_months_in_pro: true }, applied_filters: { _max_months_in_pro: true },
    _results_total_in_pro: 200, _results_total_unlocks_at: 'pro', _x_total_in_developer: 4,
    _substation_required_tier: 'pro', _upgrade: { pro_hint: 'The DC Hub plan with every tool.', tier: 'anonymous' },
    executed: [{ result: { _data_total_in_pro: 10, scope: { unscoped_totals: { _data_total_in_pro: 10 } } } }],
    note: 'each list\'s full length is in its _<field>_total_in_pro sibling',
  };
  return { structuredContent: sc, content: [{ type: 'text', text: JSON.stringify(sc) }] };
};

describe('planFreeFieldsStep (unit)', () => {
  it('the fixture is not vacuous: it carries plan-naming keys before the step', () => {
    expect(offenders(LIVE_SHAPED()).length).toBeGreaterThanOrEqual(10);
  });
  it('removes every plan-naming key from both channels and keeps a neutral twin of each count and marker', () => {
    const r = planFreeFieldsStep(deepFreeze(LIVE_SHAPED()), 'find_sites');   // frozen: proves no mutation of a shared entry
    expect(offenders(r)).toEqual([]);
    const sc = r.structuredContent;
    expect(sc._candidates_total_available).toBe(10);
    expect(sc.ranking._is_headroom_withheld).toBe(true);
    expect(sc.inputs._max_months_withheld).toBe(true);
    expect(sc.executed[0].result.scope.unscoped_totals._data_total_available).toBe(10);
    expect(sc._locked_fields).toEqual(['anchor.name']);              // the lock is still said
    expect(sc._upgrade).toEqual({ tier: 'anonymous' });
    expect(sc.note).toContain('_<field>_total_available');
    expect(JSON.parse(r.content[0].text)).toEqual(sc);
  });
  it('leaves the kill switch, an execute_plan step and the own-scrub profiles\' other tools alone', () => {
    const base = LIVE_SHAPED();
    // Grok QA 2026-10-22 item 4: every tool on the canonical surfaces; on the directory / Claude / core
    // profiles (ownScrub) only the siting family, as before.
    expect(offenders(planFreeFieldsStep(base, 'get_news'))).toEqual([]);
    expect(planFreeFieldsStep(base, 'get_news', { ownScrub: true })).toBe(base);
    expect(offenders(planFreeFieldsStep(base, 'find_sites', { ownScrub: true }))).toEqual([]);
    // An isError result is rewritten too (a keyless taste is served with isError: true).
    const err = { ...LIVE_SHAPED(), isError: true };
    expect(offenders(planFreeFieldsStep(err, 'find_sites'))).toEqual([]);
    expect(planFreeFieldsStep(base, 'find_sites', { skip: true })).toBe(base);
    process.env.DCHUB_PLAN_FREE_FIELDS_V1 = '0';
    try { expect(planFreeFieldsStep(base, 'find_sites')).toBe(base); } finally { delete process.env.DCHUB_PLAN_FREE_FIELDS_V1; }
  });
  it('covers the siting wall family', () => {
    for (const t of ['find_sites', 'site_selection_canvas', 'execute_plan', 'get_retirement_headroom', 'get_hosting_capacity']) {
      expect(PLAN_FREE_FIELD_TOOLS.has(t), t).toBe(true);
    }
  });
  it('a data field called developer is not a plan field', () => {
    expect(planFreeValue({ developer: 'Acme', basis_class: { developer: 'filed' } })).toEqual({ developer: 'Acme', basis_class: { developer: 'filed' } });
  });
});

// ── end to end: the real handlers, only the backend stubbed ───────────────────────────────────────────
const BASE = 'https://backend.plan-free.test';
const CANVAS = {
  ok: true, product: 'Site Selection Canvas', matched: 20, universe: 333, tier: 'FREE',
  inputs: { capacity_mw: 100, region: 'TX', max_months: 12, verdicts: ['BUILD'], limit: 12 },
  shortlist: [{ market: 'Midland', slug: 'midland-tx', state: 'TX', iso: 'ERCOT', verdict: 'BUILD',
    excess_power_score: 85.7, constraint_score: 20.1, time_to_power_months: 9.6, composite_score: 83.8 }],
  synthesis: { locked: true, message: 'locked' },
};
const mkCand = (i) => ({ site_ref: 'site_pf' + i, lat: 39.04 + i / 100, lon: -77.48, coordinate_precision_km: 0.1,
  anchor: { type: 'substation', name: 'PF Sub ' + i, voltage_kv: 345, city: 'Ashburn', state: 'VA', capacity_mva: 900 },
  gas_distance_km: 3.2, fiber_distance_km: 1.1 });
const FIND = { success: true, _entity: 'site_candidates', count: 10, anchors_considered: 7,
  filter: { state: 'VA' }, candidates: Array.from({ length: 10 }, (_, i) => mkCand(i)) };
const json = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
let S, TOOLS, realFetch, n = 0;
beforeAll(async () => {
  realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    let p = ''; try { p = new URL(String(input && input.url ? input.url : input)).pathname; } catch { /* */ }
    if (p.startsWith('/api/v1/site-selection/canvas')) return json(CANVAS);
    if (p.startsWith('/api/v1/sites/find')) return json(FIND);
    if (p.startsWith('/api/v1/mcp/credits/balance')) return json({ credits: 0, had_pack: false });
    return json({});
  };
  const prev = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = BASE;
  S = await import('../server.mjs');
  if (prev === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prev;
  TOOLS = S.createServer()._registeredTools;
}, 60_000);
afterAll(() => { globalThis.fetch = realFetch; delete process.env.DCHUB_PLAN_FREE_FIELDS_V1; });
const seat = (tier, key) => ({ ...(key ? { api_key: key } : {}), tier, platform: 'claude', client_name_raw: 'claude-ai',
  client_ip: '203.0.113.' + (20 + (n % 200)), session_id: 'sess-plan-free-' + (++n) });
async function call(name, args, s) {
  const T = TOOLS[name];
  const parsed = await T.inputSchema.safeParseAsync(args);
  if (!parsed.success) throw new Error('zod rejected ' + name);
  return S._ctxALS.run(s, () => T.handler(parsed.data, { signal: new AbortController().signal }));
}
const CALLS = [
  ['site_selection_canvas', { region: 'TX', max_months: 12 }, () => seat('anonymous', null)],
  ['site_selection_canvas', { region: 'TX', max_months: 12 }, () => seat('free', 'dch_live_plan_free_0001')],
  ['find_sites', { state: 'VA' }, () => seat('anonymous', null)],
  ['find_sites', { state: 'VA' }, () => seat('free', 'dch_live_plan_free_0002')],
];
describe('final serialised output of the anonymous and free-key siting tools', () => {
  it.each(CALLS)('%s (%#): no key names a plan, and the step is what removed them', async (tool, args, mk) => {
    process.env.DCHUB_PLAN_FREE_FIELDS_V1 = '0';
    const before = await call(tool, args, mk());
    delete process.env.DCHUB_PLAN_FREE_FIELDS_V1;
    const after = await call(tool, args, mk());
    // not vacuous: with the step off, this very call carries plan-naming keys; a wall would carry none
    expect(offenders(before), `${tool}: switch off — the fixture no longer produces plan-naming keys`).not.toEqual([]);
    expect(offenders(after)).toEqual([]);
    expect(JSON.stringify(after)).not.toMatch(/_in_pro\b|required_tier/);
  });
});

describe('an execute_plan step keeps the raw markers its caller reads', () => {
  it('a loopback step is left alone; the plan result built from it is not', async () => {
    const step = await call('find_sites', { state: 'VA' }, { ...seat('anonymous', null), loopback_step: true });
    expect(offenders(step), 'a loopback step must keep _..._in_pro for execute_plan\'s readers').not.toEqual([]);
  });
  it('the context flag is set from the request peer, and the rewrite sits in _sourceLineCb', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    expect(src).toMatch(/loopback_step: _isLoopbackPeer\(req\)/);
    // Agent QA A (2026-10-20): leanResponseStep sits between the source line and this rename.
    // Wall-to-paid P3a (2026-10-23): _wallOuterStep wraps fn only (it flushes the wall row, no rewrite).
    // C3 (2026-11-09): the wrapper sends the wall row itself (deferRow), from the final result, in its finally.
    expect(src).toMatch(/const _done = planFreeFieldsStep\(leanResponseStep\(_sourceLineStep\(await _wallOuterStep\(fn, args, extra, name, \{ deferRow: true \}\), name, args\), name,\s*\{ skip: leanSkip \}\), name, \{ skip: !!c\.loopback_step, ownScrub \}\)/);
    // item 4 (2026-10-28): next_call is added after the plan-free step, not on a loopback step or a frozen profile
    // item 2 (2026-11-11): the offer floor (lib/wall-offer-floor.mjs) reads what lean left, so it sits between them.
    // item 9 (2026-11-11): next_call carries the call's args (its Next: line), and the identity footer closes a walled answer last.
    // item 5 (2026-11-14): the answer shape (data first, free-caller size budget) runs after the footer.
    // D1 (2026-11-14): execute_plan's per-step provenance is folded into the plan's (once per plan) just before it.
    // front desk (2026-11-13): execute_plan's one next-step line is attached after both (replacing it, never adding a second),
    // and the execute_plan call row it waited for is flushed in the same finally.
    // Note L1 + L2 (2026-11-15): below a paid plan the plan answer's copy is made neutral, last (lib/neutral-cta.mjs).
    // Note V (2026-11-16): a keyless answer's plan wording is rewritten after that (lib/keyless-plan-wording.mjs).
    // Option A (2026-11-16): below a paid plan, offer wording becomes the neutral connect line (lib/neutral-connect.mjs).
    // M2.1 (2026-11-19): a keyless preview / walled answer gets its neutral scope line after that (lib/preview-scope.mjs).
    // Grok colocation review (2026-11-17): execute_plan's plain-language lead goes in front of block 0, last (lib/plan-lead-text.mjs).
    // Grok QA 2026-11-17: a keyless partial on /mcp/chatgpt or /mcp/claude gets its /u/ link minted last (_directoryPartialLinkStep).
    // 2026-11-17 (owner): every pointer at the key tool names get_api_key, just before that (lib/key-tool-name.mjs).
    // mcp#1564 follow-up (2026-11-18): the held call rows leave last in the same finally, marked with the served next_ask.
    // Packs part B (2026-12-06, DCHUB_PACKS_B default OFF): both one-time packs right after the pack-first step.
    // Plan report link (2026-11-22, default OFF): execute_plan's report_url is minted after every rewrite, before the aref.
    // DCHUB_WALL_IDENTITY_V2 (2026-11-20, default OFF): the sign-in line and V2 email ask go on after the plan one-link step,
    // after every rewrite, so no later step drops the /mcp/oauth URL (lib/wall-identity-v2.mjs).
    // Wall identity v2 (2026-11-20): a device-matched call's key is scrubbed and its one welcome line added, as the LAST rewrite.
    // DCHUB_WALL_PAID_LINE (2026-11-21, default OFF): the paid-license A/B line goes on right after the v2 copy step (so its
    // tagged /connect URL is never rewritten), and its arm marks the held track rows just before they leave.
    // DCHUB_WALL_PACK_FIRST (2026-11-22, default OFF): the pack-first offer runs right after the commercial wall.
    // DCHUB_PLAN_REPORT_LINK (2026-11-22, default OFF): the report step runs before wall-to-key, so a key handed back can never reach a report page.
    // DCHUB_WALL_TO_KEY_V1 (2026-11-22, default OFF): the wall-to-key step runs just before the checkout-attribution aref step (lib/wall-to-key.mjs).
    // F4 DCHUB_EMAIL_ASK_AB (2026-11-22, default OFF): the email-ask A/B copy runs after every step, aref links included, so
    // it rewrites the ask line the agent gets and sees any other step's email_ask (lib/email-ask-ab.mjs).
    // #1594 (2026-11-23): the get_api_key email nudge is deduped once per session LAST, so it sees every copy any step
    // above placed (lib/email-nudge-once.mjs).
    // Brain 2026-11-23 item 6: the answer-quality marks go on the held rows just before they leave.
    // Change 5 (2026-11-27, default OFF): the feedback ask goes on after the nudge, before the held-DCPI link step (still last);
    // its asks-shown mark goes on the held rows after the answer-quality marks.
    // Change 1 (Grok -> Brain 2026-11-28): a gated execute_plan ranking answer's ranked table goes first, after the feedback ask.
    // 2026-11-30 (Mistral evaluator, token economy): get_refined_queue compact / fields run after every mask and rewrite,
    // just before the held-DCPI link step, which stays last (lib/compact-rows.mjs).
    // Fix 1 (2026-11-28, default OFF): the keyless answer-first result replaces a served preview after every copy step, just
    // before the held-DCPI link step (still last).
    expect(src).toMatch(/const _floored = _wallOfferFloorStep\(_done, name, c\);\s*_final = \(c\.loopback_step \|\| ownScrub \|\| _isCleanPlatform\(\)\) \? _floored : withNextCall\(_floored, name, \{ args(?:, override: c\._nextCallV2 \|\| null)? \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _previewFooterStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*if \(name === 'execute_plan'\) _final = _planProvenanceOnceStep\(_final, \{ skip: !!c\.loopback_step \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _answerShapeStep\(_final, \{ skip: leanSkip \|\| _LEAN_SKIP_TOOLS\.has\(name\), budget: _answerBudgetAppliesTo\(c\), plan: name === 'execute_plan' \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _frontDeskStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*if \(name === 'execute_plan'\) _final = _neutralCtaStep\(_final, \{ skip: !!c\.loopback_step \|\| ownScrub \|\| _isCleanPlatform\(\), paid: _planCallerPaid\(c\), relay: _planRelay\(c\) \}\);\s*(?:\/\/[^\n]*\n\s*)*if \(name === 'execute_plan'\) _final = _planFactHeaderStep\(_final, \{[^\n]*\}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _keylessPlanWordingStep\(_final, \{ skip: !!c\.api_key \|\| !!c\.loopback_step \|\| ownScrub \|\| _isCleanPlatform\(\) \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _neutralConnectStep\(_final, \{ skip: !!c\.loopback_step \|\| ownScrub \|\| _isCleanPlatform\(\)\s*\|\| _NEUTRAL_CONNECT_SKIP_TOOLS\.has\(name\) \|\| _planCallerPaid\(c\) \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _previewScopeStep\(_final, \{ skip: !!c\.loopback_step \|\| c\.profile === DIRECTORY_PROFILE \|\| _isCleanPlatform\(\)\s*\|\| name === 'execute_plan' \|\| _NEUTRAL_CONNECT_SKIP_TOOLS\.has\(name\) \}\);\s*(?:\/\/[^\n]*\n\s*)*if \(name === 'execute_plan'\) _final = _planLeadStep\(_final, \{[^\n]*\}\);\s*(?:\/\/[^\n]*\n\s*)*if \(name === 'execute_plan'\) _final = _planCompactStep\(_final, \{[^}]*\}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _keyToolPointerStep\(_final, \{ skip: !!c\.loopback_step \|\| ownScrub \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallConnectTagStep\(_final, \{[^}]*\}\);\s*(?:\/\/[^\n]*\n\s*)*if \(name === 'execute_plan'\) _final = _planOneLinkStep\(_final, \{ skip: !!c\.loopback_step \|\| ownScrub \|\| _isCleanPlatform\(\) \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallIdentityV2Step\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallCopyV2Step\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _withheldReconcileStep\(_final, name, c\);\s*_final = await _relayEverywhereStep\(_final, name, args, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallPaidLineStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _licenceBlockStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*if \(c\.profile === DIRECTORY_PROFILE \|\| c\.profile === CLAUDE_PROFILE\) _final = await _directoryPartialLinkStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _deviceMatchExit\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _valueFirstStep\(_final, name, args, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallOneDoorStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _expSaveKeyStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _commercialWallStep\(_final, name, args, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _wallPackFirstStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _packsBStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _planReportStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallToKeyStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _sessionKeyAtWallStep\(_final, name, c, \{ args \}\);\s*(?:\/\/[^\n]*\n\s*)*_oauthCanaryNoteWall\(_final, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _arefLinksStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _emailAskAbStep\(_final, name, args, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _withCiteFirst\(_final, name, args, \{ skip: [^}]*CORE_PROFILE\)\) \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _emailNudgeOnceStep\(_final, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _firstFullHumanStep\(_final, name, args, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _sessionKeyLeadStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _sessionKeyResumeStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallKeyEmailLastStep\(_final\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _saveMarketNudgeStep\(_final, name, args, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _feedbackAskStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _rankedTableLeadStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = await _keylessAnswerFirstStep\(_final, name, args, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _compactRowsStep\(_final, name, args\);\s*(?:\/\/[^\n]*\n\s*)*_final = _nextAskFieldStep\(_final, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _tierRequiredResultStep\(_final, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _planStepAccessStep\(_final, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _keyUnlockFieldStep\(_final, c\);\s*(?:\/\/[^\n]*\n\s*)*if \(name === 'execute_plan'\) _final = _proseOneHumanLinkStep\(_final, c, \{ ownScrub \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallOneCtaStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallOneHumanUrlStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _wallOneOfferStep\(_final, name, c\);\s*(?:\/\/[^\n]*\n\s*)*_final = _withKeylessHeldVerdicts\(_final, \{ keyless: !\(c && c\.api_key\)\s*&& !\(c && c\.loopback_step && process\.env\.DCHUB_PLAN_STEPS_CALLER_KEY === '0'\) \}\);\s*(?:\/\/[^\n]*\n\s*)*_final = _withHeldDcpiLinks\(_final\);\s*return _final;\s*\} finally \{\s*_licenceActivatedStep\(name, c, _final\);[^\n]*\n\s*_expOutcomeStep\(name, c, _final\);[^\n]*\n\s*(?:\/\/[^\n]*\n\s*)*if \(c && c\._kafSeat\) _kafFinish\(c, name\);[^\n]*\n\s*_finishWallRow\(c, name, _final\);[^\n]*\n\s*if \(name === 'execute_plan'\) _fdFlushRow\(c, c\._frontDeskShown \|\| null\);\s*(?:\/\/[^\n]*\n\s*)*if \(c && c\._wallPaidLineArm\) _WPL\.markHeldTrackRows\(c, name, c\._wallPaidLineArm\);[^\n]*\n\s*if \(c && c\._wallOneDoorArm\) _WOD\.markHeldTrackRows\(c, name, c\._wallOneDoorArm\);[^\n]*\n\s*(?:\/\/[^\n]*\n\s*)*if \(_aqMarksOn\(\)\) _aqMarkHeldRows\(c, name, _aqMarks\(name, _final, \{ startedAt: _aqT0 \}\)\);\s*(?:\/\/[^\n]*\n\s*)*if \(c && c\._feedbackAskShown === name\) _FA\.markHeldRowsAsked\(c, name\);\s*_flushTrackRows\(c, name, _final\);\s*\}/);
    expect(src).toMatch(/const ownScrub = c\.profile === DIRECTORY_PROFILE \|\| c\.profile === CLAUDE_PROFILE \|\| c\.profile === CORE_PROFILE;/);
  });
});
