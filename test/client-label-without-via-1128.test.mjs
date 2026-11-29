// 2026-11-28: install pages and manifests now hand out the bare https://dchub.cloud/mcp
// (no ?via= tag). The funnel must still name the client from initialize clientInfo,
// and from the User-Agent when clientInfo is absent, with no via tag involved.
import { describe, it, expect } from 'vitest';
import { detectPlatformFromInit } from '../server.mjs';

const init = (name) => ({ params: { clientInfo: { name, version: '0' } } });

// clientInfo.name each client sends -> label, plus a UA the same client sends.
const CLIENTS = [
  ['claude-code', 'claude', 'claude-code/2.1'],
  ['cursor-vscode', 'cursor', 'Cursor/1.7'],
  ['gemini-cli-mcp-client', 'gemini', 'GeminiCLI/0.9'],
  ['github-copilot-developer', 'copilot', 'copilot/0.0.3'],
  ['codex-mcp-client', 'codex', 'codex_cli_rs/0.5'],
  ['opencode', 'opencode', 'opencode/1'],
];

describe('client label without a via tag', () => {
  for (const [name, label, ua] of CLIENTS) {
    it(`${name} -> ${label} from clientInfo alone`, () => {
      expect(detectPlatformFromInit(init(name), '')).toBe(label);
    });
    it(`${label} from User-Agent when clientInfo is absent`, () => {
      expect(detectPlatformFromInit({}, ua)).toBe(label);
    });
  }
});
