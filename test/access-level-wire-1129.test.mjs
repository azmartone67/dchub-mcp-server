// annotations.access -> annotations.access_level on the wire tools/list (owner 2026-11-29, lib/wall-to-key.mjs).
import { describe, it, expect, afterEach } from 'vitest';
import * as W from '../lib/wall-to-key.mjs';
import * as S from '../server.mjs';

describe('lib/wall-to-key.mjs access_level on the wire', () => {
  it('maps the four classes to the neutral words, in the same key position', () => {
    const a = { readOnlyHint: true, access: 'free', tier_required: 'anonymous', connect_url: 'u' };
    expect(Object.keys(W.accessLevelAnnotations(a))).toEqual(['readOnlyHint', 'access_level', 'tier_required', 'connect_url']);
    expect(W.accessLevelAnnotations(a).tier_required).toBe('none');
    for (const [from, to] of [['free', 'open'], ['free_preview', 'preview'], ['paid', 'keyed'], ['metered', 'keyed']]) {
      expect(W.accessLevelAnnotations({ access: from })).toEqual({ access_level: to });
    }
  });
  it('an annotation that already has access_level (DCHUB_W2K_COPY_NEUTRAL) just loses access', () => {
    expect(W.accessLevelAnnotations({ access: 'free', access_level: 'open', x: 1 })).toEqual({ access_level: 'open', x: 1 });
  });
  it('no access key: the same object', () => {
    const a = { readOnlyHint: true };
    expect(W.accessLevelAnnotations(a)).toBe(a);
    const l = { tools: [{ name: 'x', annotations: a }] };
    expect(W.withAccessLevelList(l)).toBe(l);
  });
  it('kill switch DCHUB_ACCESS_LEVEL_WIRE=0', () => {
    expect(W.accessLevelWireOn({})).toBe(true);
    expect(W.accessLevelWireOn({ DCHUB_ACCESS_LEVEL_WIRE: '0' })).toBe(false);
  });
});

describe('tier_required values on the wire (owner 2026-11-29)', () => {
  it('each canonical tier maps to a neutral word; no plan word survives', () => {
    for (const [from, to] of [['anonymous', 'none'], ['free_key', 'key'], ['email', 'key_with_email'],
      ['developer_for_full', 'full_access_key'], ['pro', 'full_access_key']]) {
      expect(W.accessLevelAnnotations({ tier_required: from }, {})).toEqual({ tier_required: to });
    }
  });
  it('an unknown value never passes through; a neutral value is kept (idempotent)', () => {
    expect(W.neutralTierRequired('lite-pro')).toBe('full_access_key');
    for (const v of ['none', 'key', 'key_with_email', 'full_access_key']) expect(W.neutralTierRequired(v)).toBe(v);
    const a = { tier_required: 'key' };
    expect(W.accessLevelAnnotations(a, {})).toBe(a);
  });
  it('kill switches are independent', () => {
    const a = { access: 'paid', tier_required: 'pro' };
    expect(W.accessLevelAnnotations(a, { DCHUB_TIER_REQUIRED_WIRE: '0' })).toEqual({ access_level: 'keyed', tier_required: 'pro' });
    expect(W.accessLevelAnnotations(a, { DCHUB_ACCESS_LEVEL_WIRE: '0' })).toEqual({ access: 'paid', tier_required: 'full_access_key' });
    expect(W.wireAnnotationsOn({ DCHUB_ACCESS_LEVEL_WIRE: '0', DCHUB_TIER_REQUIRED_WIRE: '0' })).toBe(false);
  });
});

describe('server.mjs _projectCachedList: which lists', () => {
  afterEach(() => { delete process.env.DCHUB_ACCESS_LEVEL_WIRE; delete process.env.DCHUB_TIER_REQUIRED_WIRE; });
  const canon = () => ({ tools: [{ name: 'get_grid_intelligence', description: 'd', inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, access: 'paid', tier_required: 'developer_for_full' } }] });
  it('bare /mcp: access_level, no access', () => {
    const t = S._projectCachedList(canon(), {}).tools[0];
    expect(t.annotations.access_level).toBe('keyed');
    expect(t.annotations).not.toHaveProperty('access');
    expect(t.annotations.tier_required).toBe('full_access_key');
  });
  it('a directory or core profile: untouched by this step', () => {
    for (const o of [{ dirProfile: 'chatgpt_directory' }, { dirProfile: 'claude_directory' }, { coreProfile: true }]) {
      const t = S._projectCachedList(canon(), o).tools[0];
      expect(t.annotations, JSON.stringify(o)).not.toHaveProperty('access_level');
      expect(t.annotations.tier_required, JSON.stringify(o)).toBe('developer_for_full');
    }
  });
  it('kill switch off: bare /mcp keeps access', () => {
    process.env.DCHUB_ACCESS_LEVEL_WIRE = '0';
    const t = S._projectCachedList(canon(), {}).tools[0];
    expect(t.annotations.access).toBe('paid');
    expect(t.annotations).not.toHaveProperty('access_level');
  });
});

describe('access_note (was free_answer): canonical tag only, never on a wire list (owner 2026-11-29)', () => {
  it('the canonical tag carries access_note and no free_answer', () => {
    const tag = S._accessTagFor('get_grid_scoreboard');
    expect(typeof tag.access_note).toBe('string');
    expect(tag).not.toHaveProperty('free_answer');
  });
  it('the bare /mcp wire list (list-slim) drops access_note and a stale free_answer', () => {
    const canon = { tools: [{ name: 'get_grid_scoreboard', description: 'd', inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true, access: 'free', tier_required: 'anonymous', access_note: 'n', free_answer: 'f' } }] };
    // Directory profiles strip annotations in their own projection (measured: none on /mcp/chatgpt, /mcp/claude).
    const a = S._projectCachedList(canon, {}).tools[0].annotations;
    expect(a).not.toHaveProperty('access_note');
    expect(a).not.toHaveProperty('free_answer');
  });
});
