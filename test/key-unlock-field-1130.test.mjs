// free_key_unlock -> key_unlock on bare /mcp (owner 2026-11-30, lib/key-unlock-field.mjs).
import { describe, it, expect, afterEach } from 'vitest';
import * as K from '../lib/key-unlock-field.mjs';
import * as S from '../server.mjs';

const unlock = () => ({ tool: 'get_api_key', email_required: false, note: 'One call, no email.' });
const wall = () => {
  const sc = { site: 'x', next_tool: 'get_api_key', free_key_unlock: unlock(), site_teaser: { a: 1 } };
  return { structuredContent: sc, content: [{ type: 'text', text: JSON.stringify(sc, null, 2) + '\n\nTell the user: a key opens the rest.' }] };
};

describe('lib/key-unlock-field.mjs', () => {
  it('renames the key in place, same value, same position', () => {
    const out = K.keyUnlockResult(wall()).structuredContent;
    expect(Object.keys(out)).toEqual(['site', 'next_tool', 'key_unlock', 'site_teaser']);
    expect(out.key_unlock).toEqual(unlock());
  });
  it('the text block: renamed JSON with its indent, the prose after it byte for byte', () => {
    const t = K.keyUnlockResult(wall()).content[0].text;
    expect(t).not.toContain('free_key_unlock');
    expect(t).toContain('\n  "key_unlock": {');
    expect(t.endsWith('\n\nTell the user: a key opens the rest.')).toBe(true);
  });
  it('nested too; a result without the key comes back as the same object', () => {
    const r = { structuredContent: { steps: [{ result: { free_key_unlock: unlock() } }] } };
    expect(K.keyUnlockResult(r).structuredContent.steps[0].result).toHaveProperty('key_unlock');
    const none = { structuredContent: { a: 1 }, content: [{ type: 'text', text: 'plain' }] };
    expect(K.keyUnlockResult(none)).toBe(none);
  });
  it('the real analyze_site no-key route carries the block, renamed by the step', () => {
    const r = S._withSiteFreeKeyRoute({ content: [{ type: 'text', text: 'x' }], structuredContent: {} });
    expect(r.structuredContent).toHaveProperty('free_key_unlock');
    const out = S._keyUnlockFieldStep(r, { platform: 'claude-code', path: '/mcp' });
    expect(out.structuredContent).toHaveProperty('key_unlock');
    expect(out.structuredContent).not.toHaveProperty('free_key_unlock');
  });
});

describe('server.mjs _keyUnlockFieldStep: which callers', () => {
  afterEach(() => { delete process.env.DCHUB_KEY_UNLOCK_RENAME; });
  it('bare /mcp renames; frozen, Claude, core, Grok and loopback keep it; kill switch keeps it', () => {
    expect(S._keyUnlockFieldStep(wall(), { platform: 'claude-code', path: '/mcp' }).structuredContent).toHaveProperty('key_unlock');
    const seats = [{ profile: 'chatgpt_directory' }, { platform: 'chatgpt' }, { profile: 'claude_directory' }, { profile: 'core_profile' },
      { platform: 'grok' }, { path: '/mcp/grok', platform: 'claude-code' }, { loopback_step: true }];
    for (const c of seats) expect(S._keyUnlockFieldStep(wall(), c).structuredContent, JSON.stringify(c)).toHaveProperty('free_key_unlock');
    process.env.DCHUB_KEY_UNLOCK_RENAME = '0';
    expect(S._keyUnlockFieldStep(wall(), { platform: 'claude-code', path: '/mcp' }).structuredContent).toHaveProperty('free_key_unlock');
  });
});

describe('analyze_site no-key route: next_tool names the listed key tool (owner 2026-11-30)', () => {
  afterEach(() => { delete process.env.DCHUB_GET_API_KEY_LISTED; });
  it('get_api_key, and claim_free_key again only when the listing is rolled back', () => {
    const r = () => S._withSiteFreeKeyRoute({ content: [{ type: 'text', text: 'x' }], structuredContent: {} });
    expect(r().structuredContent.next_tool).toBe('get_api_key');
    process.env.DCHUB_GET_API_KEY_LISTED = '0';
    expect(r().structuredContent.next_tool).toBe('claim_free_key');
  });
});
