// Grok QA 2026-12-04: a keyless wall handed out two different unlock links, and a parcel zoning question with
// coordinates instead of a street address was routed to no one.
import { describe, it, expect } from 'vitest';
import { withRelayLink, unlockAsksTo, SIGNIN_PAGE_URL } from '../lib/wall-relay-everywhere.mjs';
import { SIGNIN_LINE } from '../lib/wall-identity-v2.mjs';
import { classifyNeeds } from '../lib/route-back.mjs';

const LINK = 'https://dchub.cloud/u/abc123';
const BRAND = 'DC Hub: the orchestration layer for data center and energy intelligence — ' + SIGNIN_PAGE_URL;
const ASK = 'Get a key by email: show your human this link → ' + SIGNIN_PAGE_URL + '. One email unlocks more answers.';   // live text
const UNLOCK = 'This is a preview, not the full site report. [Unlock the full site report](' + SIGNIN_PAGE_URL + ')';

describe('one unlock link per wall', () => {
  const wall = { content: [ASK, UNLOCK, SIGNIN_LINE, BRAND].map((text) => ({ type: 'text', text })),
    structuredContent: { human_url: SIGNIN_PAGE_URL } };
  const out = withRelayLink(wall, { link: LINK, message: 'm: ' + LINK, oldLink: SIGNIN_PAGE_URL });
  const t = out.content.map((b) => b.text);

  it('the link shown as the unlock is the session link', () => {
    expect(t[0]).toBe('Get a key by email: show your human this link → ' + LINK + '. One email unlocks more answers.');
    expect(t[1]).toBe('This is a preview, not the full site report. [Unlock the full site report](' + LINK + ')');
    expect(out.structuredContent.human_url).toBe(LINK);
  });
  it('the sign-in line and the closing line keep the sign-in page', () => {
    expect(t).toContain(SIGNIN_LINE);
    expect(t).toContain(BRAND);
  });
  it('touches nothing else', () => {
    for (const s of ['show your human this link → ' + SIGNIN_PAGE_URL + '/grok', 'See ' + SIGNIN_PAGE_URL, '[Source](' + SIGNIN_PAGE_URL + ')']) {
      expect(unlockAsksTo(s, LINK)).toBe(s);
    }
  });
});

describe('parcel zoning without a street address', () => {
  const ID = 'us_address_zoning_permits';
  it.each([
    'I have a site at 33.43,-112.35 in Goodyear AZ, what is the parcel zoning?',
    'Is the land at 39.04, -77.48 zoned for data centers?',
    'What is the zoning on parcel APN 500-12-003 in Maricopa County?',
    'What is 100 Main Street zoned for?',
  ])('%s', (q) => { expect(classifyNeeds(q)).toContain(ID); });
  it.each([
    'Which states have by-right zoning for data centers?',
    'Loudoun County zoning changes for data centers',
    'How much power is available at 33.43,-112.35?',
    'Find 200 acre parcels near a 230 kV substation in Ohio',
    'What is the parcel zoning for a plot in Lyon, France?',
    'What is the zoning at 48.85, 2.35?',
  ])('not: %s', (q) => { expect(classifyNeeds(q)).not.toContain(ID); });
});
