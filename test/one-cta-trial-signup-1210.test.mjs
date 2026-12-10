// one-cta-trial-signup-1210.test.mjs — Grok's recheck of mcp!143 (live c28f2e0f, 2026-12-10 12:55 MST):
//  1. a fresh keyless session under the daily cap was handed a trial key (dch_trial_), and _wallOneCtaStep stood down
//     for any key, so its get_dchub_recommendation kept three /mcp/connect doors beside the /u/ link: the identity
//     footer, Grok's "If your user sets it up by hand: https://dchub.cloud/mcp/connect." and the key line tail. A trial
//     key reads the keyless wall copy (_wallCopyV2Step lets it in), so it gets one CTA too; a paid or free key does not.
//  2. keyless get_tax_incentives carried the backend's `_signup_url` (pointed at /mcp/connect by lib/wall-copy-v2.mjs)
//     in structuredContent and the JSON block. Under one CTA it names the /u/ link.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withOneCta, pointSignupUrl, HUMAN_CONNECT_RE } from '../lib/wall-one-cta.mjs';
import { HUMAN_CONNECT_LINE } from '../lib/wall-copy-v2.mjs';
import { PREVIEW_FOOTER } from '../lib/dchub-identity.mjs';
import { WALL_KEY_LINE_KEYED } from '../lib/wall-key-line.mjs';

const U = 'https://dchub.cloud/u/sfc4pq';
const MC = 'https://dchub.cloud/mcp/connect';
const KEYED_LINE = WALL_KEY_LINE_KEYED.replace('https://dchub.cloud/connect', MC);
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');
const links = (p) => new Set((p.match(/https:\/\/\S+/g) || []).map((l) => l.replace(/[).,`*]+$/, '')));
const FOOTER_MC = PREVIEW_FOOTER.split(' — ')[0] + ' — ' + MC;

describe('lib: hand set-up line and _signup_url under one CTA', () => {
  it('HUMAN_CONNECT_RE matches the built line', () => {
    expect(('Sign in at https://dchub.cloud/mcp/grok/oauth. ' + HUMAN_CONNECT_LINE).replace(HUMAN_CONNECT_RE, ''))
      .toBe('Sign in at https://dchub.cloud/mcp/grok/oauth.');
  });
  it('the Grok trial-key recommendation as served live: only the /u/ link is left', () => {
    const before = {
      content: [
        { type: 'text', text: 'Withheld here: pocket rank score and score.\nSee the full answer: ' + U },
        { type: 'text', text: JSON.stringify({ human_url: U, preview_is_partial: true, _signup_url: MC }) },
        { type: 'text', text: 'Sign in at https://dchub.cloud/mcp/grok/oauth to keep your history. ' + HUMAN_CONNECT_LINE },
        { type: 'text', text: KEYED_LINE },
        { type: 'text', text: '→ **For your human:** the withheld fields need a DC Hub licence: ' + U },
        { type: 'text', text: FOOTER_MC },
      ],
      structuredContent: { human_url: U, preview_is_partial: true, _signup_url: MC, data: [1] },
    };
    const out = withOneCta(before, { previewWall: true });
    const p = prose(out);
    expect(p).not.toContain('connect');
    expect(p).not.toContain('More at');
    expect(p).toContain('then call bind_email with this key and their email.');
    expect([...links(p)].filter((l) => !l.includes('/mcp/grok/oauth'))).toEqual([U]);
    expect(out.structuredContent._signup_url).toBe(U);
    expect(out.structuredContent.data).toBe(before.structuredContent.data);
    const j = JSON.parse(out.content.find((b) => /^\s*\{/.test(b.text)).text);
    expect(j._signup_url).toBe(U);
    expect(j.human_url).toBe(U);
    // input not mutated
    expect(before.structuredContent._signup_url).toBe(MC);
  });
  it('pointSignupUrl: only a connect _signup_url, only with a /u/ link; otherwise the same object', () => {
    for (const v of [MC, 'https://dchub.cloud/connect', MC + '?via=mcp-wall&wall=connect']) {
      expect(pointSignupUrl({ _signup_url: v }, U)._signup_url).toBe(U);
    }
    for (const o of [{ _signup_url: 'https://dchub.cloud/signup' }, { _signup_url: MC + '/x' }, { a: 1 }]) {
      expect(pointSignupUrl(o, U)).toBe(o);
    }
    const o = { _signup_url: MC };
    expect(pointSignupUrl(o, '')).toBe(o);
    expect(pointSignupUrl(null, U)).toBe(null);
  });
  it('an answer with no /u/ link is returned unchanged even with a connect _signup_url', () => {
    const r = { content: [{ type: 'text', text: 'x' }], structuredContent: { _signup_url: MC } };
    expect(withOneCta(r, { previewWall: true })).toBe(r);
  });
});

describe('server: _wallOneCtaStep lets a trial key in, not a paid key', () => {
  let S; const prev = {};
  const FLAGS = { DCHUB_WALL_ONE_CTA: '1', DCHUB_INTERNAL_KEY: 'one-cta-trial-1210', DCHUB_API_BASE: 'https://backend.one-cta-trial.test' };
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    S = await import('../server.mjs');
  }, 120_000);
  afterAll(() => { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const answer = () => ({
    content: [
      { type: 'text', text: 'See the full answer: ' + U },
      { type: 'text', text: JSON.stringify({ human_url: U, preview_is_partial: true, _signup_url: MC }) },
      { type: 'text', text: KEYED_LINE },
      { type: 'text', text: FOOTER_MC },
    ],
    structuredContent: { human_url: U, preview_is_partial: true, _signup_url: MC },
  });
  const ctx = (extra) => ({ tier: 'free', platform: 'claude-code', session_id: 's-1210', ...extra });
  for (const [label, extra] of [['dch_trial_ key', { api_key: 'dch_trial_abc' }], ['is_trial flag', { api_key: 'k123', is_trial: true }],
    ['keyless', {}]]) {
    it(`${label}: one CTA applied`, () => {
      const out = S._wallOneCtaStep(answer(), 'get_dchub_recommendation', ctx(extra));
      const p = prose(out);
      expect(p).not.toContain('connect');
      expect(links(p)).toEqual(new Set([U]));
      expect(out.structuredContent._signup_url).toBe(U);
    });
  }
  it('a paid / free key (not trial): untouched, same object', () => {
    const r = answer();
    expect(S._wallOneCtaStep(r, 'get_dchub_recommendation', ctx({ api_key: 'dch_live_abc' }))).toBe(r);
  });
  it('flag OFF: a trial key is untouched', () => {
    process.env.DCHUB_WALL_ONE_CTA = '0';
    try {
      const r = answer();
      expect(S._wallOneCtaStep(r, 'get_dchub_recommendation', ctx({ api_key: 'dch_trial_abc' }))).toBe(r);
    } finally { process.env.DCHUB_WALL_ONE_CTA = '1'; }
  });
});
