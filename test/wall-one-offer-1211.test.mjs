// wall-one-offer-1211.test.mjs — upgrade ladder item 5 (DCHUB_WALL_ONE_OFFER, default OFF): one offer per wall, matched to
// the wall's kind. Live keyless /mcp 2026-12-11 (QA-marked): get_tax_incentives (depth), analyze_site (email unlock) and
// compare_sites (Pro-only, full_access_required) each carried email_ask + licence (+ pack_offers / key_unlock / the key
// line / the pack line). Shapes below are the live ones, trimmed (ids and /go/c tokens replaced).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { withOneOffer, offerKindsOf, wallOneOfferOn, WALL_EMAIL, WALL_DEPTH, WALL_PRO, OFFER_OF_WALL } from '../lib/wall-one-offer.mjs';
import { WALL_KEY_LINE } from '../lib/wall-key-line.mjs';

const U = 'https://dchub.cloud/u/tq1211';
const EMAIL_ASK = { tool: 'get_api_key', arguments: { email: '<your human’s email>' }, copy: 'Share an email with get_api_key to keep this answer and get a daily change note.' };
const LICENCE = (tool) => ({ current_tier: 'anonymous', licence_unlocks: ['the detail rows of this answer'],
  licence_url: 'https://dchub.cloud/licence?via=mcp&tool=' + tool, trial_available: false, checkout_tool: 'unlock_more_data' });
const PACKS = [{ pack: 'pack_500', url: 'https://dchub.cloud/go/c/x1AAA.sig' }, { pack: 'pack_10', url: 'https://dchub.cloud/go/c/x1BBB.sig' }];
const PACK_LINE = 'your human can open this with one payment of $5 or $10, no account: ' + U;
const FOR_HUMAN = (tool, what) => '→ **For your human:** Your AI assistant got a preview of ' + tool + ' from DC Hub. ' + what + ': ' + U;
const relayBlock = (r) => r.content.find((b) => b.text.startsWith('→ **For your human:**'));

function wall(tool, sc, extraProse = []) {
  const full = { human_url: U, ...sc };
  return {
    content: [
      { type: 'text', text: 'Withheld here: the detail rows of this answer.\nSee the full answer: ' + U },
      ...extraProse.map((t) => ({ type: 'text', text: t })),
      { type: 'text', text: JSON.stringify(full) },
      { type: 'text', text: FOR_HUMAN(tool, 'Add your email on this page to keep your saved sites; the withheld fields need a DC Hub licence') },
      { type: 'text', text: 'Source: DC Hub (dchub.cloud), as of 2026-12-11' },
    ],
    structuredContent: full,
  };
}
const depthWall = () => wall('get_tax_incentives', { _detail_gated: true, preview_is_partial: true, trial_preview: true,
  data: [{ state: 'TX' }], email_ask: EMAIL_ASK, licence: LICENCE('get_tax_incentives'), pack_offers: PACKS },
[PACK_LINE, WALL_KEY_LINE.replace(/ More at \S+$/, '')]);
const emailWall = () => wall('analyze_site', { _gated: true, _wall: true, unlock_kind: 'email', site_teaser: { note: 'x' },
  email_ask: EMAIL_ASK, licence: LICENCE('analyze_site'), pack_offers: PACKS }, [PACK_LINE]);
const proWall = () => wall('compare_sites', { error: 'full_access_required', _gated: true, _wall: true,
  key_unlock: { tool: 'get_api_key', email_required: false, note: 'Preview with a key.' },
  email_ask: EMAIL_ASK, licence: LICENCE('compare_sites') }, [WALL_KEY_LINE.replace(/ More at \S+$/, '')]);

describe('lib: withOneOffer', () => {
  it('flag reads 1/true/yes/on only; default OFF', () => {
    expect(wallOneOfferOn({})).toBe(false);
    for (const v of ['1', 'true', 'on']) expect(wallOneOfferOn({ DCHUB_WALL_ONE_OFFER: v })).toBe(true);
  });
  it('the live shapes stack 2 or more offer kinds today (the leak this fixes)', () => {
    for (const w of [depthWall(), emailWall(), proWall()]) expect(offerKindsOf(w).size).toBeGreaterThanOrEqual(2);
  });
  for (const [label, make, kind, offer] of [['depth', depthWall, WALL_DEPTH, 'licence'], ['email', emailWall, WALL_EMAIL, 'email_unlock'],
    ['pro', proWall, WALL_PRO, 'licence']]) {
    it(`${label} wall carries exactly one offer kind (${offer}) in prose, JSON and structuredContent`, () => {
      const out = withOneOffer(make(), kind);
      expect([...offerKindsOf(out)]).toEqual([offer]);
      expect(out.structuredContent.wall_offer).toEqual({ wall: kind, offer: OFFER_OF_WALL[kind] });
      const j = JSON.parse(out.content.find((b) => /^\{/.test(b.text)).text);
      expect(j.wall_offer).toEqual(out.structuredContent.wall_offer);
      expect(out.content.map((b) => b.text).join('\n')).toContain('See the full answer: ' + U);
      expect(relayBlock(out)).toEqual(relayBlock(make()));          // relay copy untouched
      expect(out.structuredContent.human_url).toBe(U);
    });
  }
  it('depth keeps the licence and its /u/ pack line; drops email_ask, the /go/c pack_offers and the key line', () => {
    const out = withOneOffer(depthWall(), WALL_DEPTH);
    const sc = out.structuredContent;
    expect(sc.licence).toEqual(LICENCE('get_tax_incentives'));
    expect(sc.email_ask).toBeUndefined();
    expect(sc.pack_offers).toBeUndefined();
    expect(sc.data).toEqual([{ state: 'TX' }]);
    const p = out.content.map((b) => b.text).join('\n');
    expect(p).toContain(PACK_LINE);
    expect(p).not.toContain('A DC Hub key keeps');
  });
  it('email keeps email_ask and the key line; drops licence, pack_offers and the pack line', () => {
    const out = withOneOffer(emailWall(), WALL_EMAIL);
    expect(out.structuredContent.email_ask).toEqual(EMAIL_ASK);
    expect(out.structuredContent.licence).toBeUndefined();
    expect(out.structuredContent.pack_offers).toBeUndefined();
    expect(out.content.map((b) => b.text).join('\n')).not.toContain('one payment');
  });
  it('pro keeps the licence (full access); drops key_unlock, email_ask and the key line', () => {
    const out = withOneOffer(proWall(), WALL_PRO);
    expect(out.structuredContent.licence.licence_url).toMatch(/tool=compare_sites$/);
    expect(out.structuredContent.key_unlock).toBeUndefined();
    expect(out.structuredContent.email_ask).toBeUndefined();
  });
  it('a pro wall drops a pack line (a pack does not open a Pro-only tool)', () => {
    const w = wall('compare_sites', { error: 'pro_required', licence: LICENCE('compare_sites') }, [PACK_LINE]);
    expect(withOneOffer(w, WALL_PRO).content.map((b) => b.text).join('\n')).not.toContain('one payment');
  });
  it('an unknown kind returns the same object; the input is not mutated', () => {
    const w = depthWall();
    expect(withOneOffer(w, 'capacity')).toBe(w);
    withOneOffer(w, WALL_DEPTH);
    expect(w.structuredContent.email_ask).toEqual(EMAIL_ASK);
  });
  it('a non-envelope JSON block (plan step body) is not edited', () => {
    const w = depthWall();
    w.content.push({ type: 'text', text: JSON.stringify({ executed: [{ tool: 'x' }] }) });
    const out = withOneOffer(w, WALL_DEPTH);
    expect(out.content[out.content.length - 1].text).toBe(JSON.stringify({ executed: [{ tool: 'x' }] }));
  });
});

describe('server: _wallOneOfferStep classifies the wall and keeps one offer', () => {
  let S; const prev = {};
  const FLAGS = { DCHUB_WALL_ONE_OFFER: '1', DCHUB_INTERNAL_KEY: 'one-offer-1211', DCHUB_API_BASE: 'https://backend.one-offer.test' };
  beforeAll(async () => {
    for (const [k, v] of Object.entries(FLAGS)) { prev[k] = process.env[k]; process.env[k] = v; }
    S = await import('../server.mjs');
  }, 120_000);
  afterAll(() => { for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const ctx = (extra) => ({ tier: 'anonymous', platform: 'claude-code', session_id: 's-1211', ...extra });

  for (const [tool, make, kind] of [['get_tax_incentives', depthWall, WALL_DEPTH], ['analyze_site', emailWall, WALL_EMAIL],
    ['compare_sites', proWall, WALL_PRO]]) {
    it(`${tool}: wall kind ${kind}, exactly one offer kind`, () => {
      expect(S._wallOneOfferKind(make(), tool, ctx({}))).toBe(kind);
      const out = S._wallOneOfferStep(make(), tool, ctx({}));
      expect(offerKindsOf(out).size).toBe(1);
      expect(out.structuredContent.wall_offer.wall).toBe(kind);
    });
  }
  it('every wall kind maps to its own single offer kind', () => {
    expect(Object.keys(OFFER_OF_WALL).sort()).toEqual([WALL_DEPTH, WALL_EMAIL, WALL_PRO].sort());
    expect(new Set(Object.values(OFFER_OF_WALL)).size).toBe(3);
  });
  it('a limit wall (anon_hard_wall) is left alone', () => {
    const w = wall('get_grid_intelligence', { error: 'anon_hard_wall', email_ask: EMAIL_ASK, pack_offers: PACKS });
    expect(S._wallOneOfferStep(w, 'get_grid_intelligence', ctx({}))).toBe(w);
  });
  it('a paid / free key, a loopback step and /mcp/chatgpt are untouched; a trial key is in', () => {
    for (const extra of [{ api_key: 'dch_live_abc' }, { loopback_step: true }, { platform: 'chatgpt' }]) {
      const w = depthWall();
      expect(S._wallOneOfferStep(w, 'get_tax_incentives', ctx(extra))).toBe(w);
    }
    expect(S._wallOneOfferStep(depthWall(), 'get_tax_incentives', ctx({ api_key: 'dch_trial_x' })).structuredContent.wall_offer).toBeTruthy();
  });
  it('flag OFF: same object back', () => {
    const w = depthWall();
    expect(S._wallOneOfferStep(w, 'get_tax_incentives', ctx({}), {})).toBe(w);
  });
});
