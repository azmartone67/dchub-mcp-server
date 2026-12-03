// Microsoft 365 Copilot agent connector: the capability set is frozen (Partner Center ticket 5864963, 2026-12-01).
//
// Microsoft's 2026-11-26 report on package 1.0.3 said the connector's capabilities changed between submissions.
// They had: the package's mcptools.json was rewritten for 1.0.3 while /mcp/core kept serving the 1.0.2 wording,
// and on 2026-11-28 three /mcp/core descriptions changed again (#1848), after the package was submitted. Copilot
// reads mcptools.json at install and calls the live server, so the two must be the same document.
//
// This suite pins, against the real server (backend stubbed):
//   * /mcp/core tools/list is byte-for-byte the tools array in integrations/m365/appPackage/mcptools.json
//     (names, order, titles, descriptions, input schemas, annotations);
//   * the action list is exactly the ten names Microsoft reviewed, in order;
//   * the manifest points at /mcp/core and at that mcptools.json, and its description carries the
//     get-started, sign-up and help links and no prices or plan names.
// Changing a core tool now fails here first. To change one on purpose: edit lib/core-profile.mjs, regenerate
// mcptools.json from /mcp/core tools/list, bump the manifest version, and resubmit the package to Microsoft.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = path.join(ROOT, 'integrations/m365/appPackage');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(PKG, 'manifest.json'), 'utf8'));
const MCPTOOLS = JSON.parse(fs.readFileSync(path.join(PKG, 'mcptools.json'), 'utf8'));

// The ten actions in the package Microsoft reviewed (1.0.2 and 1.0.3 list the same names in this order).
const FROZEN_ACTIONS = ['plan_and_answer', 'find_sites', 'evaluate_site', 'compare_sites', 'market_snapshot',
  'rank_markets', 'grid_power', 'fiber_connectivity', 'facility_lookup', 'get_evidence'];

let S, PORT, httpServer, stub;

beforeAll(async () => {
  stub = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  const prevBase = process.env.DCHUB_API_BASE;
  process.env.DCHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
  S = await import('../server.mjs');
  if (prevBase === undefined) delete process.env.DCHUB_API_BASE; else process.env.DCHUB_API_BASE = prevBase;
  await new Promise((r) => { httpServer = S.app.listen(0, '127.0.0.1', r); });
  PORT = httpServer.address().port;
}, 60_000);

afterAll(async () => {
  if (httpServer) await new Promise((r) => httpServer.close(r));
  if (stub) await new Promise((r) => stub.close(r));
});

async function coreToolsList() {
  const res = await fetch(`http://127.0.0.1:${PORT}/mcp/core`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  const raw = await res.text();
  const line = raw.split('\n').find((l) => l.startsWith('data: '));
  return JSON.parse(line ? line.slice(6) : raw).result.tools;
}

describe('M365 agent connector: frozen capability set', () => {
  it('the package lists exactly the ten reviewed actions, in order', () => {
    expect(MCPTOOLS.tools.map((t) => t.name)).toEqual(FROZEN_ACTIONS);
  });

  it('/mcp/core tools/list is the same document as the package mcptools.json', async () => {
    const live = await coreToolsList();
    expect(live.map((t) => t.name)).toEqual(FROZEN_ACTIONS);
    for (let i = 0; i < FROZEN_ACTIONS.length; i++) {
      // Per tool first, so a failure names the tool that drifted.
      expect(live[i], `${FROZEN_ACTIONS[i]} drifted from integrations/m365/appPackage/mcptools.json`).toEqual(MCPTOOLS.tools[i]);
    }
    expect(JSON.stringify(live)).toBe(JSON.stringify(MCPTOOLS.tools));
  });

  it('every action is read-only and carries a title', () => {
    for (const t of MCPTOOLS.tools) {
      expect(t.annotations && t.annotations.readOnlyHint, t.name).toBe(true);
      expect(typeof t.title === 'string' && t.title.length > 0, t.name).toBe(true);
    }
  });
});

describe('M365 agent connector: manifest', () => {
  const ac = MANIFEST.agentConnectors && MANIFEST.agentConnectors[0];
  it('points Copilot at /mcp/core and at the frozen tool file', () => {
    expect(MANIFEST.agentConnectors).toHaveLength(1);
    expect(ac.toolSource.remoteMcpServer.mcpServerUrl).toBe('https://dchub.cloud/mcp/core');
    expect(ac.toolSource.remoteMcpServer.mcpToolDescription.file).toBe('mcptools.json');
    expect(fs.existsSync(path.join(PKG, MANIFEST.icons.color))).toBe(true);
    expect(fs.existsSync(path.join(PKG, MANIFEST.icons.outline))).toBe(true);
  });

  // 1.0.3 signed in through OAuthPluginVault and Microsoft's testers got "Could not verify connection. Try again."
  // on every surface; 1.0.2 (None) had connected. No sign-in stands between Copilot and /mcp/core.
  it('connects without sign-in, under the Agent Connector app ID, at 1.0.6 or later', () => {
    expect(ac.toolSource.remoteMcpServer.authorization).toEqual({ type: 'None' });
    expect(MANIFEST.description.full).not.toMatch(/account is required|sign in with/i);
    // This is the Agent Connector. 9473927d-2270-489e-b92f-4c0c604e1eee is a different app, the Copilot Studio agent.
    expect(MANIFEST.id).toBe('d6fb0cee-ce59-4508-8d47-dcd98296766b');
    const [a, b, c] = MANIFEST.version.split('.').map(Number);
    expect(a * 1e6 + b * 1e3 + c).toBeGreaterThanOrEqual(1_000_006);
  });

  it('every link in the manifest is an https://dchub.cloud URL', () => {
    const urls = JSON.stringify({ ...MANIFEST, $schema: '' }).match(/(https?:\/\/|mailto:)[^\s"\\)]+/g);
    expect(urls.length).toBeGreaterThan(5);
    expect(urls.filter((u) => !/^https:\/\/dchub\.cloud(\/|\.?$)/.test(u))).toEqual([]);
  });

  it('the description carries get-started, sign-up and help links (Microsoft validation item)', () => {
    const full = MANIFEST.description.full;
    expect(full).toContain('Get started: https://dchub.cloud/connect');
    expect(full).toContain('Sign up: https://dchub.cloud/signup');
    expect(full).toContain('Help and support: https://dchub.cloud/support');
    expect(full).toMatch(/Contact: https:\/\/dchub\.cloud\/support/);
    // The links sit near the top, before the feature list, not after it.
    expect(full.indexOf('https://dchub.cloud/connect')).toBeLessThan(full.indexOf('What you can do:'));
    expect(ac.description).toContain('https://dchub.cloud/connect');
    expect(ac.description).toContain('https://dchub.cloud/support');
  });

  it('within Teams manifest limits, and names no price or plan', () => {
    expect(MANIFEST.description.short.length).toBeLessThanOrEqual(80);
    expect(MANIFEST.description.full.length).toBeLessThanOrEqual(4000);
    expect(MANIFEST.name.short.length).toBeLessThanOrEqual(30);
    const text = [MANIFEST.description.short, MANIFEST.description.full, ac.description].join('\n');
    expect(text).not.toMatch(/\$\s?\d|\bUSD\b|per month|\/mo\b|\b(free|pro|enterprise|developer|starter|trial|pricing)\b/i);
  });
});
