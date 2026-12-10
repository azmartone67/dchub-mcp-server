// prose-one-human-link-1210.test.mjs — Grok QA 2026-12-10: a keyless execute_plan answer's prose sent the person to two
// places, the /u/ link in block 0 and "More at https://dchub.cloud/mcp/connect" on the key line in block 2. Behind
// DCHUB_PROSE_ONE_HUMAN_LINK (default OFF) the later tail goes; the rest of the key line, the JSON and structuredContent stay.
import { describe, it, expect } from 'vitest';
import { withOneHumanLink, proseOneHumanLinkOn, PROSE_ONE_HUMAN_LINK_FLAG } from '../lib/prose-one-human-link.mjs';
import { WALL_KEY_LINE } from '../lib/wall-key-line.mjs';
import { _proseOneHumanLinkStep } from '../server.mjs';

const U = 'https://dchub.cloud/u/dm58m2';
// The key line as served live (lib/wall-copy-v2.mjs rewrites its /connect to /mcp/connect).
const KEY_LINE_LIVE = WALL_KEY_LINE.replace('https://dchub.cloud/connect', 'https://dchub.cloud/mcp/connect');
const JSON1 = JSON.stringify({ human_url: U, _entity: 'plan_execution',
  email_ask: { copy: KEY_LINE_LIVE }, relay: { url: 'https://dchub.cloud/mcp/connect' } });
// The live keyless Dallas answer of 2026-12-10, block by block (the shape every one of Dallas, Ohio and Phoenix had).
const live = () => ({
  content: [
    { type: 'text', text: 'Source: DC Hub (dchub.cloud), as of 2026-11-30. Some steps came back as previews; the JSON names what was held back and the link to relay.\n\n'
      + 'Withheld here: planning horizon, the rows past this preview and time to power in months.\nSee the full answer: ' + U },
    { type: 'text', text: JSON1 },
    { type: 'text', text: KEY_LINE_LIVE + '\n\nSteps whose held-back fields an email does not open: step 2 (get_refined_queue).' },
    { type: 'text', text: '→ **For your human:** Your AI assistant got a preview of execute_plan from DC Hub: ' + U },
  ],
  structuredContent: { human_url: U, email_ask: { copy: KEY_LINE_LIVE } },
});
const prose = (r) => r.content.filter((b) => !/^\s*[{[]/.test(b.text)).map((b) => b.text).join('\n');
const humanLinks = (t) => (t.match(/https:\/\/dchub\.cloud\/(?:u\/|upgrade\/h\/|(?:mcp\/)?connect)\S*/g) || []);

describe('withOneHumanLink', () => {
  it('the live Dallas answer: the prose names one human link, the /u/ link', () => {
    const before = live();
    expect(new Set(humanLinks(prose(before))).size).toBe(2);   // the bug: /u/ and /mcp/connect
    const out = withOneHumanLink(before);
    expect(new Set(humanLinks(prose(out)))).toEqual(new Set([U]));
    // Only the tail goes: the key sentence itself stays.
    expect(out.content[2].text.startsWith('A DC Hub key keeps saved shortlists, alerts and tracked changes across sessions; it is optional. '
      + 'If your user wants one, ask for their email first, then call get_api_key.\n\nSteps whose')).toBe(true);
  });
  it('JSON blocks and structuredContent are not edited', () => {
    const r = live();
    const out = withOneHumanLink(r);
    expect(out.content[1]).toBe(r.content[1]);
    expect(out.structuredContent).toBe(r.structuredContent);
  });
  it('a tail before the first human link stays (it is then the only link so far)', () => {
    const r = { content: [{ type: 'text', text: KEY_LINE_LIVE }, { type: 'text', text: 'See the full answer: ' + U }] };
    expect(withOneHumanLink(r)).toBe(r);
  });
  it('a tail after the link in the same block goes; /upgrade/h/ counts as the human link; tagged connect urls too', () => {
    const H = 'https://dchub.cloud/upgrade/h/abc123';
    const r = { content: [{ type: 'text', text: `Open ${H}. Key line. More at https://dchub.cloud/connect?via=mcp-wall&wall=connect` }] };
    expect(withOneHumanLink(r).content[0].text).toBe(`Open ${H}. Key line.`);
  });
  it('no human link: the same object', () => {
    const r = { content: [{ type: 'text', text: KEY_LINE_LIVE }] };
    expect(withOneHumanLink(r)).toBe(r);
  });
});

describe('_proseOneHumanLinkStep (server.mjs)', () => {
  it('flag OFF by default: the answer is returned as is', () => {
    expect(proseOneHumanLinkOn({})).toBe(false);
    const r = live();
    expect(_proseOneHumanLinkStep(r, {}, { env: {} })).toBe(r);
  });
  it('flag ON: one human link; the reviewed profiles and loopback steps are skipped', () => {
    const env = { [PROSE_ONE_HUMAN_LINK_FLAG]: '1' };
    expect(new Set(humanLinks(prose(_proseOneHumanLinkStep(live(), {}, { env }))))).toEqual(new Set([U]));
    const r = live();
    expect(_proseOneHumanLinkStep(r, {}, { env, ownScrub: true })).toBe(r);
    expect(_proseOneHumanLinkStep(r, { loopback_step: true }, { env })).toBe(r);
  });
  it('only 1/true/yes/on turn it on', () => {
    for (const v of ['1', 'true', 'YES', 'on']) expect(proseOneHumanLinkOn({ [PROSE_ONE_HUMAN_LINK_FLAG]: v })).toBe(true);
    for (const v of ['0', 'false', '', 'off']) expect(proseOneHumanLinkOn({ [PROSE_ONE_HUMAN_LINK_FLAG]: v })).toBe(false);
  });
});
