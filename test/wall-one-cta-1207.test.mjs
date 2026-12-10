// wall-one-cta-1207.test.mjs — Grok QA 2026-12-04 P3: the keyless analyze_site wall carried four calls to action
// (/u/ link, /mcp/oauth, /mcp/connect, get_api_key). Behind DCHUB_WALL_ONE_CTA (default OFF) it keeps only the /u/ link.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { withOneCta, uLinkOf, wallOneCtaOn, WALL_ONE_CTA_FLAG } from '../lib/wall-one-cta.mjs';
import { SIGNIN_LINE, emailAskLine } from '../lib/wall-identity-v2.mjs';

const U = 'https://dchub.cloud/u/p7devy';
const JSON0 = JSON.stringify({ status: 'gated_preview', human_url: U,
  email_ask: { tool: 'get_api_key', arguments: { email: '<email>' }, copy: emailAskLine() } });
// The live 2026-12-07 keyless analyze_site wall, block by block.
const live = () => ({
  content: [
    { type: 'text', text: 'Site infrastructure verdict BUILD; market verdict for Salt Lake City CAUTION (DC Hub, as of 2026-12-07).\n'
      + 'See the full answer: ' + U + '\nThis is a preview, not the full site report. Get a key by email:\n\n[Unlock the full site report](' + U + ')' },
    { type: 'text', text: JSON0 },
    { type: 'text', text: SIGNIN_LINE },
    { type: 'text', text: emailAskLine() },
    { type: 'text', text: '(agent) When a result is partial, show your user the human_message (or for_your_human) text and its link. Do not invent withheld numbers.' },
    { type: 'text', text: '→ **For your human:** Your AI assistant got a preview of analyze_site from DC Hub. An email on this page opens the full answer: ' + U },
    { type: 'text', text: 'DC Hub: the orchestration layer for data center and energy intelligence — https://dchub.cloud/mcp/connect' },
  ],
  structuredContent: { status: 'gated_preview', human_url: U },
});
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');

describe('withOneCta', () => {
  it('leaves only the /u/ link as a call to action', () => {
    const out = withOneCta(live());
    const p = prose(out);
    expect(p).not.toContain('/mcp/oauth');
    expect(p).not.toContain('/mcp/connect');
    expect(p).not.toContain('get_api_key');
    expect(p).toContain(U);
    expect(p).toContain('For your human');
    const links = p.match(/https:\/\/\S+/g).map((l) => l.replace(/[).]+$/, ''));
    expect(new Set(links)).toEqual(new Set([U]));
  });
  it('JSON block and structuredContent are untouched (the structured email_ask call stays)', () => {
    const r = live();
    const out = withOneCta(r);
    expect(out.content.find((b) => b.text === JSON0)).toBeTruthy();
    expect(out.structuredContent).toBe(r.structuredContent);
  });
  it('the market form of the email ask goes too, inside a longer block', () => {
    const r = { content: [{ type: 'text', text: 'Lead ' + U + '. ' + emailAskLine('salt-lake-city') + ' Tail.' }] };
    expect(withOneCta(r).content[0].text).toBe('Lead ' + U + '. Tail.');
  });
  it('no /u/ link: the answer is returned as is (it never loses its last link)', () => {
    const r = live();
    r.content = r.content.map((b) => ({ ...b, text: b.text.split(U).join('https://dchub.cloud/pricing') }));
    r.content[1] = { type: 'text', text: '{}' };
    expect(withOneCta(r)).toBe(r);
    expect(uLinkOf(r)).toBe('');
  });
  it('nothing to remove: same object', () => {
    const r = { content: [{ type: 'text', text: 'See ' + U }] };
    expect(withOneCta(r)).toBe(r);
  });
  it('flag is OFF unless set', () => {
    expect(wallOneCtaOn({})).toBe(false);
    expect(wallOneCtaOn({ [WALL_ONE_CTA_FLAG]: '1' })).toBe(true);
    expect(wallOneCtaOn({ [WALL_ONE_CTA_FLAG]: '0' })).toBe(false);
  });
});

describe('server.mjs _wallOneCtaStep', () => {
  let S;
  beforeAll(async () => { S = await import('../server.mjs'); }, 120_000);
  afterEach(() => { delete process.env[WALL_ONE_CTA_FLAG]; });
  const ctx = (o = {}) => ({ _pendingWallHits: [{ name: 'analyze_site', sent: false }], platform: 'claude-code', ...o });

  it('flag OFF (default): unchanged, byte for byte', () => {
    const r = live();
    expect(S._wallOneCtaStep(r, 'analyze_site', ctx())).toBe(r);
  });
  it('flag ON, keyless gated answer: one call to action', () => {
    process.env[WALL_ONE_CTA_FLAG] = '1';
    const out = S._wallOneCtaStep(live(), 'analyze_site', ctx());
    expect(prose(out)).not.toContain('/mcp/oauth');
    expect(prose(out)).not.toContain('get_api_key');
  });
  it('flag ON: a keyed (non-trial) caller, a ChatGPT client, a plan step and get_api_key are untouched', () => {
    process.env[WALL_ONE_CTA_FLAG] = '1';
    for (const [name, c] of [['analyze_site', ctx({ api_key: 'dch_live_x' })], ['analyze_site', ctx({ platform: 'chatgpt' })],
      ['analyze_site', ctx({ loopback_step: true })], ['get_api_key', ctx()]]) {
      const r = live();
      expect(S._wallOneCtaStep(r, name, c)).toBe(r);
    }
  });
  it('the step runs before the held-DCPI steps that stay last', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
    const a = src.indexOf('_final = _wallOneCtaStep(_final, name, c);');
    expect(a).toBeGreaterThan(src.indexOf('_final = await _emailNudgeOnceStep(_final, c);'));
    expect(a).toBeLessThan(src.indexOf('_final = _withHeldDcpiLinks(_final);'));
  });
});
