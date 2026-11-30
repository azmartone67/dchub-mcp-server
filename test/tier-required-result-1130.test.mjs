// tier_required values in tools/call results read the neutral words (owner 2026-11-30, lib/tier-required-result.mjs).
import { describe, it, expect, afterEach } from 'vitest';
import * as T from '../lib/tier-required-result.mjs';
import * as S from '../server.mjs';

const NEUTRAL = new Set(['none', 'key', 'key_with_email', 'full_access_key']);

describe('lib/tier-required-result.mjs', () => {
  it('maps every value the server and backend emit; an unknown one never passes through', () => {
    for (const [from, to] of [['identified', 'key'], ['free_key', 'key'], ['free', 'key'], ['email', 'key_with_email'],
      ['anonymous', 'none'], ['developer_for_full', 'full_access_key'], ['pro', 'full_access_key'], ['paid', 'full_access_key'],
      ['developer', 'full_access_key'], ['pack10', 'full_access_key'], ['lite-pro', 'full_access_key']]) {
      const out = T.neutralTierResult({ structuredContent: { tier_required: from } });
      expect(out.structuredContent.tier_required, from).toBe(to);
    }
  });
  it('rewrites at any depth, prefixed keys too, and escaped JSON inside strings', () => {
    const r = { structuredContent: { tier_masked: { tier_required: 'identified', fields: ['a'] }, highest_tier_required: 'pro',
      steps: [{ text: '{"tier_required":"lite-pro","x":1}' }], note: 'tier_required is a field', n: 1 } };
    const sc = T.neutralTierResult(r).structuredContent;
    expect(sc.tier_masked).toEqual({ tier_required: 'key', fields: ['a'] });
    expect(sc.highest_tier_required).toBe('full_access_key');
    expect(sc.steps[0].text).toBe('{"tier_required":"full_access_key","x":1}');
    expect(sc.note).toBe('tier_required is a field');
    expect(sc.n).toBe(1);
  });
  it('a text block keeps its indent and the prose after its JSON byte for byte', () => {
    const text = '{\n  "tier_required": "free_key",\n  "m": "x"\n}\n\nTell the user: a key opens this.';
    const out = T.neutralTierResult({ content: [{ type: 'text', text }, { type: 'image', data: 'z' }] });
    expect(out.content[0].text).toBe(text.replace('"free_key"', '"key"'));
    expect(out.content[1]).toEqual({ type: 'image', data: 'z' });
    const esc = JSON.stringify({ s: JSON.stringify({ tier_required: 'pack10' }) });
    expect(T.neutralTierText(esc)).toBe(JSON.stringify({ s: JSON.stringify({ tier_required: 'full_access_key' }) }));
  });
  it('idempotent, and the same object when nothing changes', () => {
    const r = { structuredContent: { tier_required: 'identified' }, content: [{ type: 'text', text: '{"tier_required":"email"}' }] };
    const once = T.neutralTierResult(r);
    expect(T.neutralTierResult(once)).toBe(once);
    const clean = { structuredContent: { a: 1, tier_required: null }, content: [{ type: 'text', text: 'no tier here' }] };
    expect(T.neutralTierResult(clean)).toBe(clean);
  });
  it('every output value is one of the four neutral words', () => {
    const vals = ['identified', 'free_key', 'email', 'anonymous', 'pro', 'paid', 'whatever'];
    for (const v of vals) expect(NEUTRAL.has(T.neutralTierResult({ structuredContent: { tier_required: v } }).structuredContent.tier_required), v).toBe(true);
  });
  it('kill switch DCHUB_TIER_REQUIRED_RESULT=0', () => {
    expect(T.tierRequiredResultOn({})).toBe(true);
    expect(T.tierRequiredResultOn({ DCHUB_TIER_REQUIRED_RESULT: '0' })).toBe(false);
  });
});

describe('server.mjs _tierRequiredResultStep: which callers', () => {
  afterEach(() => { delete process.env.DCHUB_TIER_REQUIRED_RESULT; });
  const r = () => ({ structuredContent: { tier_required: 'identified' }, content: [{ type: 'text', text: '{"tier_required":"free_key"}' }] });
  it('bare /mcp: neutral words in structuredContent and text', () => {
    const out = S._tierRequiredResultStep(r(), { platform: 'claude-code' });
    expect(out.structuredContent.tier_required).toBe('key');
    expect(out.content[0].text).toBe('{"tier_required":"key"}');
  });
  it('untouched: ChatGPT, Claude directory, core, Grok (platform and /mcp/grok pack), loopback plan steps, kill switch', () => {
    const seats = [{ profile: 'chatgpt_directory' }, { platform: 'chatgpt' }, { profile: 'claude_directory' }, { profile: 'core_profile' },
      { platform: 'grok' }, { listed_pack: { pack: 'grok' } }, { path: '/mcp/grok', platform: 'claude-code' }, { path: '/mcp/grok/oauth' },
      { loopback_step: true }];
    for (const c of seats) expect(S._tierRequiredResultStep(r(), c).structuredContent.tier_required, JSON.stringify(c)).toBe('identified');
    process.env.DCHUB_TIER_REQUIRED_RESULT = '0';
    expect(S._tierRequiredResultStep(r(), { platform: 'claude-code' }).structuredContent.tier_required).toBe('identified');
  });
});
