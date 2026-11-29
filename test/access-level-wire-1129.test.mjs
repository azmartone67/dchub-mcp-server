// annotations.access -> annotations.access_level on the wire tools/list (owner 2026-11-29, lib/wall-to-key.mjs).
import { describe, it, expect, afterEach } from 'vitest';
import * as W from '../lib/wall-to-key.mjs';
import * as S from '../server.mjs';

describe('lib/wall-to-key.mjs access_level on the wire', () => {
  it('maps the four classes to the neutral words, in the same key position', () => {
    const a = { readOnlyHint: true, access: 'free', tier_required: 'anonymous', connect_url: 'u' };
    expect(Object.keys(W.accessLevelAnnotations(a))).toEqual(['readOnlyHint', 'access_level', 'tier_required', 'connect_url']);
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

describe('server.mjs _projectCachedList: which lists', () => {
  afterEach(() => { delete process.env.DCHUB_ACCESS_LEVEL_WIRE; });
  const canon = () => ({ tools: [{ name: 'get_grid_intelligence', description: 'd', inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, access: 'paid', tier_required: 'developer_for_full' } }] });
  it('bare /mcp: access_level, no access', () => {
    const t = S._projectCachedList(canon(), {}).tools[0];
    expect(t.annotations.access_level).toBe('keyed');
    expect(t.annotations).not.toHaveProperty('access');
  });
  it('a directory or core profile: untouched by this step', () => {
    for (const o of [{ dirProfile: 'chatgpt_directory' }, { dirProfile: 'claude_directory' }, { coreProfile: true }]) {
      const t = S._projectCachedList(canon(), o).tools[0];
      expect(t.annotations, JSON.stringify(o)).not.toHaveProperty('access_level');
    }
  });
  it('kill switch off: bare /mcp keeps access', () => {
    process.env.DCHUB_ACCESS_LEVEL_WIRE = '0';
    const t = S._projectCachedList(canon(), {}).tools[0];
    expect(t.annotations.access).toBe('paid');
    expect(t.annotations).not.toHaveProperty('access_level');
  });
});
