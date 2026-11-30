// ★HARD GATE, NO NETWORK. The 2026-11-30 daily manifest sync (run 46431078399)
// wrote a 10-tool toolspec.json: refresh-toolspec.mjs asked the bare /mcp, which
// now serves the LEAN list to unnamed clients (DCHUB_LEAN_LIST_DEFAULT=1).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { DEFAULT_MCP_URL, shrinkReason } from '../scripts/refresh-toolspec.mjs';

describe('refresh-toolspec reads the full catalog, and refuses a shrunken list', () => {
  it('defaults to ?catalog=full', () => {
    expect(new URL(DEFAULT_MCP_URL).searchParams.get('catalog')).toBe('full');
  });
  it('refuses the 11-30 shape: 10 tools replacing the committed snapshot', () => {
    const prev = fs.readFileSync(new URL('../toolspec.json', import.meta.url), 'utf8');
    expect(JSON.parse(prev).length).toBeGreaterThan(50);
    expect(shrinkReason(prev, 10)).toMatch(/under 90%/);
  });
  it('accepts an equal, slightly smaller or larger list', () => {
    const prev = JSON.stringify(Array.from({ length: 99 }, (_, i) => ({ name: `t${i}` })));
    expect(shrinkReason(prev, 99)).toBeNull();
    expect(shrinkReason(prev, 90)).toBeNull();
    expect(shrinkReason(prev, 120)).toBeNull();
    expect(shrinkReason(prev, 88)).toMatch(/under 90%/);
  });
  it('has nothing to compare against an unreadable or empty snapshot', () => {
    expect(shrinkReason('not json', 10)).toBeNull();
    expect(shrinkReason('[]', 10)).toBeNull();
  });
});
