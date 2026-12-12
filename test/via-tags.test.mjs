// via-tags.test.mjs: directory and partner via tags for the key-mint channel (2026-11-12). Pure unit test.
import { describe, it, expect } from 'vitest';
import { DIRECTORY_VIA_TAGS, DIRECTORY_VIA_ALIASES, CLIENT_VIA_TAGS, OTHER_VIA, directoryViaTag, keyMintVia, isPageVia, connectViaTagOn } from '../lib/via-tags.mjs';

describe('directoryViaTag', () => {
  it('names every directory and partner the owner listed', () => {
    for (const t of ['glama', 'smithery', 'pulsemcp', 'mcpso', 'mcpmarket', 'context7', 'docker', 'arcade', 'muse',
      'registry', 'pipeworx', 'anythingmcp', 'airbyte', 'filament']) {
      expect(DIRECTORY_VIA_TAGS, t).toContain(t);
      expect(directoryViaTag(t)).toBe(t);
    }
  });
  it('resolves aliases and is case-insensitive', () => {
    expect(directoryViaTag('mcp.so')).toBe('mcpso');
    expect(directoryViaTag('MCP-Market')).toBe('mcpmarket');
    expect(directoryViaTag('official-registry')).toBe('registry');
    for (const [a, t] of Object.entries(DIRECTORY_VIA_ALIASES)) expect(DIRECTORY_VIA_TAGS, a).toContain(t);
  });
  it('is null for anything unregistered or not a string', () => {
    for (const v of ['twitter', '', '  ', null, undefined, 42, {}]) expect(directoryViaTag(v)).toBeNull();
  });
});

describe('keyMintVia: bounded, sanitized, falls back to other', () => {
  it('registered tag -> itself; any other name -> other; nothing -> null', () => {
    expect(keyMintVia('glama')).toBe('glama');
    expect(keyMintVia('some-new-site')).toBe(OTHER_VIA);
    expect(keyMintVia('')).toBeNull();
    expect(keyMintVia(null)).toBeNull();
    expect(keyMintVia(undefined)).toBeNull();
  });
  it('the output set is closed: registered directory tags, client tags (E6, 2026-11-14) plus other, never free text', () => {
    const allowed = new Set([...DIRECTORY_VIA_TAGS, ...CLIENT_VIA_TAGS, OTHER_VIA]);
    for (const v of ['a', 'x'.repeat(40), 'weird.name_1', 'glama.ai', 'mcp.so', 'unknown-partner', 'devin', 'cursor', 'copilot-cli']) {
      expect(allowed.has(keyMintVia(v)), v).toBe(true);
    }
  });
});

// 2026-12-11: page tags from the dchub.cloud install / connect pages are labels, never a key-mint channel.
describe('isPageVia and keyMintVia on page tags', () => {
  it('recognises install-<x> and connect-<x> only', () => {
    for (const v of ['install-cursor', 'install-claude-code', 'connect-bedrock', 'INSTALL-zed']) expect(isPageVia(v)).toBe(true);
    for (const v of ['install', 'install-', 'installcursor', 'cursor', 'pricing', 'connect_claude', 'x-install-cursor', null, 3])
      expect(isPageVia(v)).toBe(false);
  });
  it('DCHUB_CONNECT_VIA_TAG on: a page tag forwards nothing (as the bare URL did), not other', () => {
    const on = { DCHUB_CONNECT_VIA_TAG: '1' };
    expect(keyMintVia('install-cursor', on)).toBeNull();
    expect(keyMintVia('connect-claude', on)).toBeNull();
    expect(keyMintVia('somegateway', on)).toBe(OTHER_VIA);
    expect(keyMintVia('glama', on)).toBe('glama');
  });
  it('DCHUB_CONNECT_VIA_TAG unset or off: a page tag is forwarded as other, exactly as before', () => {
    for (const env of [{}, { DCHUB_CONNECT_VIA_TAG: '' }, { DCHUB_CONNECT_VIA_TAG: '0' }, { DCHUB_CONNECT_VIA_TAG: 'off' }]) {
      expect(keyMintVia('install-cursor', env)).toBe(OTHER_VIA);
      expect(keyMintVia('connect-claude', env)).toBe(OTHER_VIA);
    }
  });
  it('default env is process.env, read at call time', () => {
    const prev = process.env.DCHUB_CONNECT_VIA_TAG;
    try {
      delete process.env.DCHUB_CONNECT_VIA_TAG;
      expect(keyMintVia('install-cursor')).toBe(OTHER_VIA);
      process.env.DCHUB_CONNECT_VIA_TAG = 'true';
      expect(keyMintVia('install-cursor')).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.DCHUB_CONNECT_VIA_TAG; else process.env.DCHUB_CONNECT_VIA_TAG = prev;
    }
  });
  it('connectViaTagOn: default off', () => {
    for (const v of [undefined, '', '0', 'false', 'no', 'off', 'x']) expect(connectViaTagOn({ DCHUB_CONNECT_VIA_TAG: v })).toBe(false);
    for (const v of ['1', 'true', 'YES', ' on ']) expect(connectViaTagOn({ DCHUB_CONNECT_VIA_TAG: v })).toBe(true);
    expect(connectViaTagOn(null)).toBe(false);
  });
});
