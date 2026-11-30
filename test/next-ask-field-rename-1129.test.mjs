// next_ask.free -> next_ask.callable_now on the served answer (owner 2026-11-29, lib/next-ask-field.mjs).
import { describe, it, expect, afterEach } from 'vitest';
import * as F from '../lib/next-ask-field.mjs';
import * as S from '../server.mjs';
import { CLAUDE_PROFILE } from '../lib/claude-directory.mjs';
import { DIRECTORY_PROFILE } from '../lib/chatgpt-directory.mjs';
import { CORE_PROFILE } from '../lib/core-profile.mjs';

const ask = { tool: 'rank_markets', question: 'Show your human the link in human_url. Meanwhile, call rank_markets.', after: 'human_url', free: true };
const result = () => ({
  content: [{ type: 'text', text: 'Answer.' }, { type: 'text', text: JSON.stringify({ ok: true, next_ask: ask }, null, 2) }],
  structuredContent: { ok: true, next_ask: { ...ask }, steps: [{ tool: 'x', next_ask: { tool: 'bind_email', free: true } }] },
});

describe('lib/next-ask-field.mjs', () => {
  it('renames the key in place, same value, same order, structuredContent and JSON text', () => {
    const out = F.renameNextAskField(result());
    expect(Object.keys(out.structuredContent.next_ask)).toEqual(['tool', 'question', 'after', 'callable_now']);
    expect(out.structuredContent.next_ask.callable_now).toBe(true);
    expect(out.structuredContent.steps[0].next_ask).toEqual({ tool: 'bind_email', callable_now: true });
    const j = JSON.parse(out.content[1].text);
    expect(j.next_ask.callable_now).toBe(true);
    expect('free' in j.next_ask).toBe(false);
    expect(out.content[1].text).toMatch(/^\{\n  "ok"/);   // indent kept
    expect(out.content[0]).toEqual({ type: 'text', text: 'Answer.' });
  });
  it('a JSON object followed by prose (the wall text block): the object is renamed, the prose kept byte for byte', () => {
    const json = JSON.stringify({ ok: true, note: 'a "quoted" } brace', next_ask: ask });
    const prose = '\n\nTell the user: open https://dchub.cloud/x {not json}.';
    const out = F.renameNextAskField({ content: [{ type: 'text', text: json + prose }] }).content[0].text;
    expect(out.endsWith(prose)).toBe(true);
    const head = JSON.parse(out.slice(0, out.length - prose.length));
    expect(head.next_ask.callable_now).toBe(true);
    expect('free' in head.next_ask).toBe(false);
    expect(head.note).toBe('a "quoted" } brace');
  });
  it('leaves an answer without the field identical (same object)', () => {
    const r = { content: [{ type: 'text', text: '{"next_ask":{"tool":"a"}}' }], structuredContent: { next_ask: { tool: 'a' } } };
    expect(F.renameNextAskField(r)).toBe(r);
  });
  it('only next_ask.free moves: a `free` key elsewhere is untouched', () => {
    const r = { structuredContent: { tier_upgrade: 'free', annotations: { access: 'free' }, x: { free: true } } };
    expect(F.renameNextAskField(r)).toBe(r);
  });
  it('kill switch DCHUB_NEXT_ASK_RENAME=0', () => {
    expect(F.nextAskRenameOn({})).toBe(true);
    expect(F.nextAskRenameOn({ DCHUB_NEXT_ASK_RENAME: '0' })).toBe(false);
  });
});

describe('server.mjs _nextAskFieldStep: which seats', () => {
  afterEach(() => { delete process.env.DCHUB_NEXT_ASK_RENAME; });
  const renamed = (c) => S._nextAskFieldStep(result(), c).structuredContent.next_ask.callable_now === true;
  it('bare /mcp keyless and keyed callers get the new name', () => {
    expect(renamed({ platform: 'cursor' })).toBe(true);
    expect(renamed({ platform: 'claude-code', api_key: 'dch_x' })).toBe(true);
  });
  it('frozen and reviewed surfaces keep `free` byte for byte', () => {
    for (const c of [
      { profile: DIRECTORY_PROFILE }, { legacy_wall_copy: true }, { platform: 'chatgpt' }, { platform: 'openai-mcp' },
      { platform: 'grok' }, { listed_pack: { pack: 'grok' }, listed_pack_known: true },
      // /mcp/grok with a non-Grok client and DCHUB_NEXT_ASK_V2 off (no listed_pack): live 2026-11-30 this was renamed
      { path: '/mcp/grok', platform: 'claude-code' }, { path: '/mcp/grok/oauth' },
      { profile: CLAUDE_PROFILE }, { profile: CORE_PROFILE }, { loopback_step: true },
    ]) {
      const r = result();
      expect(S._nextAskFieldStep(r, c), JSON.stringify(c)).toBe(r);
    }
  });
  it('kill switch off: unchanged', () => {
    process.env.DCHUB_NEXT_ASK_RENAME = '0';
    const r = result();
    expect(S._nextAskFieldStep(r, { platform: 'cursor' })).toBe(r);
  });
});
