// one-cta-dcpi-claim-1210.test.mjs — Grok's recheck of mcp!145 (live 0183698a, 2026-12-10 14:30 MST). Under one CTA,
// keyless / trial get_dchub_recommendation and get_tax_incentives still carried, beside the /u/ link:
//  1. the relay sentence "... is behind this link: https://dchub.cloud/mcp/connect" (and "behind this link → ...");
//  2. the DCPI clause "not the 0-100 DCPI composite at https://dchub.cloud/mcp/connect" / "scored 0-100 and published
//     at https://dchub.cloud/mcp/connect" (the backend sends /dcpi/<slug>; the one-link wall rule gave it way to the
//     wall link), in prose AND in structuredContent / the JSON block (top_pocket.pocket_rank_basis);
//  3. tax `_upgrade_cta` "... with a key — POST /api/v1/keys/claim for a key in 30s."
// Strings below are copied from the live answers read 2026-12-10 (keyless, QA-marked).
import { describe, it, expect } from 'vitest';
import { withOneCta, oneCtaString, oneCtaData } from '../lib/wall-one-cta.mjs';

const U = 'https://dchub.cloud/u/k4fhuj';
const MC = 'https://dchub.cloud/mcp/connect';
const LIVE_RECO = 'Right now DC Hub ranks North Kansas City (SPP, MO) as the top data-center-friendly pocket — verdict BUILD, '
  + 'Pocket rank score 65.6 — a deployability ranking, not the 0-100 DCPI composite at ' + MC + '. Full ranking: the '
  + '"For your human" link in this response.';
const LIVE_BASIS = 'Pocket rank score is the DC Hub deployability ranking for this page (excess power minus half '
  + 'grid-constraint minus a time-to-power penalty, plus a verdict bonus); it is unbounded and can be negative. It is NOT '
  + 'the DCPI composite, which is scored 0-100 and published at ' + MC;
const LIVE_CTA = 'All 50 US states shown with structural fields (rating, has_incentive, tax-type flags). Get full detail '
  + '(summary, duration, min investment, jobs required, source) with a key — POST /api/v1/keys/claim for a key in 30s.';
const RELAY = 'I got a preview from DC Hub. The full answer, with the full recommendation set and the intel behind it, is '
  + 'behind this link: ' + MC;

describe('oneCtaString', () => {
  it('drops the DCPI clause link, keeps the sentence', () => {
    expect(oneCtaString(LIVE_RECO, U)).toContain('not the 0-100 DCPI composite. Full ranking');
    expect(oneCtaString(LIVE_BASIS, U)).toMatch(/It is NOT the DCPI composite, which is scored 0-100$/);
  });
  it('names the /u/ link in the relay sentence (both forms, click tag too)', () => {
    expect(oneCtaString(RELAY, U)).toBe(RELAY.replace(MC, U));
    expect(oneCtaString('; the full answer is behind this link → ' + MC + '?via=mcp-wall&wall=connect. Your key', U))
      .toBe('; the full answer is behind this link → ' + U + '. Your key');
  });
  it('tax _upgrade_cta names the /u/ link, not the API call', () => {
    const t = oneCtaString(LIVE_CTA, U);
    expect(t).not.toContain('keys/claim');
    expect(t).toMatch(/jobs required, source\) with a key: https:\/\/dchub\.cloud\/u\/k4fhuj\.$/);
  });
  it('leaves other strings alone and needs a /u/ link', () => {
    for (const s of ['Sign in at ' + MC + '.', 'not the 0-100 DCPI composite at https://dchub.cloud/dcpi/ashburn.', 'plain']) {
      expect(oneCtaString(s, U)).toBe(s);
    }
    expect(oneCtaString(LIVE_RECO, '')).toBe(LIVE_RECO);
  });
});

describe('oneCtaData', () => {
  it('same object back when nothing matches; citation keys untouched', () => {
    const o = { a: { b: ['x', 1] }, citation: 'DCPI composite at ' + MC };
    expect(oneCtaData(o, U)).toBe(o);
  });
});

describe('withOneCta on the live shapes', () => {
  const sc = {
    human_url: U, preview_is_partial: true, recommendation_live: LIVE_RECO,
    top_pocket: { market: 'North Kansas City', pocket_rank_basis: LIVE_BASIS }, data: [1],
  };
  const before = {
    content: [
      { type: 'text', text: LIVE_RECO + '\n→ **For your human:** ' + RELAY },
      { type: 'text', text: JSON.stringify(sc) },
      { type: 'text', text: 'See the full answer: ' + U },
    ],
    structuredContent: sc,
  };
  it('recommendation: no /mcp/connect anywhere, /u/ is the only door', () => {
    const out = withOneCta(before, { previewWall: true });
    const all = out.content.map((b) => b.text).join('\n') + JSON.stringify(out.structuredContent);
    expect(all).not.toContain('mcp/connect');
    expect(out.structuredContent.top_pocket.pocket_rank_basis).toMatch(/scored 0-100$/);
    expect(out.structuredContent.data).toBe(sc.data);
    expect(JSON.parse(out.content[1].text).recommendation_live).toContain('DCPI composite. Full ranking');
    expect(out.content[0].text).toContain('is behind this link: ' + U);
    expect(before.structuredContent.top_pocket.pocket_rank_basis).toBe(LIVE_BASIS); // not mutated
  });
  it('tax: _upgrade_cta in both channels', () => {
    const tsc = { human_url: U, _detail_gated: true, _upgrade_cta: LIVE_CTA, _signup_url: MC };
    const out = withOneCta({ content: [{ type: 'text', text: JSON.stringify(tsc) }, { type: 'text', text: 'Full: ' + U }],
      structuredContent: tsc }, { previewWall: true });
    expect(out.structuredContent._upgrade_cta).not.toContain('keys/claim');
    expect(JSON.parse(out.content[0].text)._upgrade_cta).toBe(out.structuredContent._upgrade_cta);
    expect(out.structuredContent._signup_url).toBe(U);
  });
  it('no /u/ link: returned unchanged (same object)', () => {
    const r = { content: [{ type: 'text', text: LIVE_RECO }], structuredContent: { top_pocket: { pocket_rank_basis: LIVE_BASIS } } };
    expect(withOneCta(r, { previewWall: true })).toBe(r);
  });
});
