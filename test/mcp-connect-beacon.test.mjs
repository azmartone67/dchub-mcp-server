// /mcp/connect visit beacon (2026-12-11, owner-approved draft): behind DCHUB_MCP_CONNECT_BEACON (default off) the
// sign-in page carries a second inline script that posts {via: "mcp-connect", src: <client>} to the site's visit
// counter once per browser session, and the CSP allows exactly that script by its own hash. Off: no beacon script,
// and the page and the CSP are byte-identical to before.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  CONNECT_SCRIPT, CONNECT_CSP, BEACON_SCRIPT, VISIT_API, MCP_CONNECT_BEACON_FLAG, mcpConnectBeaconOn, renderConnectPage,
} from '../lib/mcp-connect-page.mjs';

const SRC = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const FORBIDDEN = /\$|\b(pro|developer|enterprise|starter|founding|business|team|trial|free|paid|premium|tier|tiers|plan|plans|pricing|price|prices|upgrade|subscribe|subscription)\b|\/mo\b|per month/i;
const sha = (s) => createHash('sha256').update(s).digest('base64');
const scripts = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

describe('flag', () => {
  it('is off unless set to an on value', () => {
    expect(MCP_CONNECT_BEACON_FLAG).toBe('DCHUB_MCP_CONNECT_BEACON');
    expect(mcpConnectBeaconOn({})).toBe(false);
    for (const v of ['', '0', 'false', 'off', 'no']) expect(mcpConnectBeaconOn({ DCHUB_MCP_CONNECT_BEACON: v })).toBe(false);
    for (const v of ['1', 'true', 'YES', ' on ']) expect(mcpConnectBeaconOn({ DCHUB_MCP_CONNECT_BEACON: v })).toBe(true);
  });
});

describe('off: unchanged', () => {
  it('one script, the sign-in one, and the old CSP', () => {
    const html = renderConnectPage({ client: 'cursor' });
    expect(scripts(html)).toEqual([CONNECT_SCRIPT]);
    expect(html).not.toContain(VISIT_API);
    expect(CONNECT_CSP(false)).toBe(CONNECT_CSP());
    expect(CONNECT_CSP()).not.toContain(sha(BEACON_SCRIPT));
  });
});

describe('on: the beacon', () => {
  it('rides after the sign-in script and the CSP names both hashes, nothing else', () => {
    const html = renderConnectPage({ client: 'cursor', beacon: true });
    expect(scripts(html)).toEqual([CONNECT_SCRIPT, BEACON_SCRIPT]);
    const csp = CONNECT_CSP(true);
    expect(csp).toContain(`script-src 'sha256-${sha(CONNECT_SCRIPT)}' 'sha256-${sha(BEACON_SCRIPT)}' https://static.cloudflareinsights.com;`);
    expect(csp).toContain("connect-src 'self' ");       // the visit post is same-origin
  });

  it('posts via mcp-connect and the client already on the page, once per session, and never throws', () => {
    expect(BEACON_SCRIPT).toContain(`'${VISIT_API}'`);
    expect(BEACON_SCRIPT).toContain("via:'mcp-connect',src:c");
    expect(BEACON_SCRIPT).toContain("getAttribute('data-client')");
    expect(BEACON_SCRIPT).toContain('sessionStorage');
    expect(BEACON_SCRIPT).not.toMatch(/email|apiKey|cookie|location|document\.referrer/i);
    expect(BEACON_SCRIPT.trim().startsWith('(function(){\n  try{')).toBe(true);
    expect(BEACON_SCRIPT).not.toMatch(FORBIDDEN);
  });

  it('reads the resolved client the form already names (never the raw ?client= value)', () => {
    expect(renderConnectPage({ client: 'claude', beacon: true })).toMatch(/<form id="signin"[^>]* data-client="claude"/);
    const keyFrom = (s) => (s === 'cursor' ? 'cursor' : null);
    const persist = () => ({ cursor: { file: '~/.cursor/mcp.json', config: { mcpServers: {} } } });
    expect(renderConnectPage({ client: 'cursor', beacon: true, clientKeyFrom: keyFrom, persist }))
      .toMatch(/<form id="signin"[^>]* data-client="cursor"/);
    expect(renderConnectPage({ client: '"><script>x', beacon: true })).not.toMatch(/data-client=/);
  });
});

describe('server.mjs wiring', () => {
  it('reads the flag once per request and passes the same value to the page and the CSP', () => {
    expect(SRC).toMatch(/const beacon = _mcpConnectBeaconOn\(\);/);
    expect(SRC).toMatch(/_renderConnectPage\(\{ client, persist: _persistConfig, clientKeyFrom: _clientKeyFromNames, beacon \}\)/);
    expect(SRC).toContain("res.set('Content-Security-Policy', CONNECT_CSP(beacon));");
  });
});
