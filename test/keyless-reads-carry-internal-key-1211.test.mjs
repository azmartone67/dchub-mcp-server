// Keyless MCP answers stay ungated: the backend serves full rows to this server's own internal key, so every callAPI read
// must send it, whoever the caller is. The backend half (same body with its gate on and off) is tested in its own repo.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const fnSrc = src.slice(src.indexOf('async function callAPI('), src.indexOf('// An AbortSignal.timeout() abort'));
function build(ctx) {
  const seen = [];
  const f = new Function('API_BASE', 'INTERNAL_KEY', 'getCtx', '_isQaCaller', 'QA_MARKER_HEADER', '_forwardCallerTier', '_CW', 'fetch',
    '_upstreamError', '_upstreamRetryable', '_withStatusEnvelope', '_withStatusTransportError', '_isTimeoutError', fnSrc + '\nreturn callAPI;');
  const call = f('http://backend.test', 'internal-test-value', () => ctx, () => false, 'X-DCHub-QA', () => {}, { forwardLinkedKey() {} },
    async (u, o) => { seen.push({ u, h: o.headers }); return { ok: true, status: 200, text: async () => '{"rows":1}' }; },
    () => null, () => null, () => null, () => null, () => false);
  return { call, seen };
}
describe('a keyless caller\'s backend read', () => {
  for (const path of ['/api/v1/fiber/metro', '/api/v1/fiber/metro/dallas', '/api/market-intelligence']) {
    it(`${path}: sends the internal key and no caller key`, async () => {
      const { call, seen } = build({ platform: 'claude', session_id: 's1' });
      expect(await call(path)).toEqual({ rows: 1 });
      expect(seen[0].h['X-Internal-Key']).toBe('internal-test-value');
      expect(seen[0].h['X-API-Key']).toBeUndefined();
    });
  }
  it('get_metro_fiber reads through callAPI', () => {
    const tool = src.slice(src.indexOf("trackedTool(srv, 'get_metro_fiber'"), src.indexOf("trackedTool(srv, 'get_energy_prices'"));
    expect(tool).toContain('await callAPI(path)');
  });
});
