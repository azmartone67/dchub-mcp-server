// one-cta-pointer-fields-1211.test.mjs — brain recheck 2026-12-11 (live 69dd98f6, keyless, DCHUB_WALL_ONE_CTA on):
// three doors to /mcp/connect were left beside the /u/ link:
//  1. analyze_site structuredContent `site_teaser.unlock_url`;
//  2. execute_plan `intent_answer.relay.url` (structuredContent and the JSON block);
//  3. get_grid_intelligence preview line "After your user signs in at https://dchub.cloud/mcp/connect or shares an email
//     with get_api_key, call get_grid_intelligence again ...".
// Under one CTA each names the /u/ link. Other fields keep their value.
import { describe, it, expect } from 'vitest';
import { withOneCta, oneCtaData, oneCtaString } from '../lib/wall-one-cta.mjs';

const U = 'https://dchub.cloud/u/ujt49d';
const MC = 'https://dchub.cloud/mcp/connect';

describe('one CTA: pointer fields and the sign-in sentence', () => {
  it('analyze_site site_teaser.unlock_url names the /u/ link', () => {
    const before = {
      content: [{ type: 'text', text: 'See the full site report: ' + U }],
      structuredContent: { human_url: U, site_teaser: { note: 'n', coordinate_source: 'caller_lat_lon', unlock_url: MC } },
    };
    const out = withOneCta(before, { previewWall: true });
    expect(out.structuredContent.site_teaser.unlock_url).toBe(U);
    expect(out.structuredContent.site_teaser.note).toBe('n');
    expect(JSON.stringify(out)).not.toContain('mcp/connect');
  });

  it('execute_plan intent_answer.relay.url names the /u/ link in structuredContent and the JSON block', () => {
    const ia = { as_of: '2026-11-30', relay: { url: MC, text: 'Your AI assistant ran 3 DC Hub lookups.', instruction: 'i' } };
    const before = {
      content: [
        { type: 'text', text: 'Dallas answer. Full answer: ' + U },
        { type: 'text', text: JSON.stringify({ intent_answer: ia }) },
      ],
      structuredContent: { intent_answer: ia },
    };
    const out = withOneCta(before);
    expect(out.structuredContent.intent_answer.relay.url).toBe(U);
    expect(JSON.parse(out.content[1].text).intent_answer.relay.url).toBe(U);
    expect(JSON.stringify(out)).not.toContain('mcp/connect');
  });

  it('get_grid_intelligence sign-in sentence names the /u/ link, the email step stays', () => {
    const line = 'After your user signs in at ' + MC + ' or shares an email with get_api_key, call get_grid_intelligence again in this session for the full brief.';
    expect(oneCtaString(line, U)).toBe('After your user signs in at ' + U + ' or shares an email with get_api_key, call get_grid_intelligence again in this session for the full brief.');
    const out = withOneCta({ content: [{ type: 'text', text: 'Preview: ' + U + '\n\n' + line }] });
    expect(out.content[0].text).not.toContain('mcp/connect');
    expect(out.content[0].text).toContain('shares an email with get_api_key');
  });

  it('leaves other fields alone: a url not under relay, a non-connect unlock_url, citation text', () => {
    const node = { url: MC, links: { url: MC }, unlock_url: 'https://dchub.cloud/pricing', relay: { url: 'https://dchub.cloud/dcpi/dallas' }, citation: 'signs in at ' + MC };
    expect(oneCtaData(node, U)).toBe(node);
  });

  it('no /u/ link in the prose: the answer comes back unchanged', () => {
    const r = { content: [{ type: 'text', text: 'no link' }], structuredContent: { site_teaser: { unlock_url: MC } } };
    expect(withOneCta(r)).toBe(r);
  });
});
