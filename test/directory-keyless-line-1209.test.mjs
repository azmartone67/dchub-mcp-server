// Owner 2026-12-09: "add the keyless line to claude and chatgpt". search_facilities on /mcp/claude, /mcp/muse,
// /mcp/chatgpt and /mcp/chatgpt/oauth says what a keyless call returns, as /mcp and /.well-known/mcp.json do (Grok
// 12-09 recheck of mcp!113, tools/list item). The frozen-profile pins were re-pinned for this one field in
// test/dcpi-spelled-out-first-1128, test/fixtures/chatgpt-toolset.frozen.json and the pre-claude snapshot.
import { describe, it, expect } from 'vitest';
import { CLAUDE_SEARCH_DESCRIPTIONS } from '../lib/claude-directory.mjs';
import { DIRECTORY_TOOLS } from '../lib/chatgpt-directory.mjs';

const LINE = 'Keyless: names, locations and published MW; specs need a full-access key.';
describe('tools/list: search_facilities says what a keyless call returns on the directory profiles', () => {
  it('/mcp/claude and /mcp/muse', () => expect(CLAUDE_SEARCH_DESCRIPTIONS.search_facilities.endsWith(LINE)).toBe(true));
  it('/mcp/chatgpt and /mcp/chatgpt/oauth', () => expect(DIRECTORY_TOOLS.search_facilities.endsWith(LINE)).toBe(true));
});
