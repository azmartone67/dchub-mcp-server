// Grok 2026-12-09 item B: exp_email_ask_ab arm B can carry the /u/ wall line (option 1) or its fallback (option 3),
// chosen by DCHUB_EMAIL_ASK_B_COPY. Arm A and the default ('named') are unchanged.
import { describe, it, expect } from 'vitest';
import * as EAB from '../lib/email-ask-ab.mjs';
import { armFor, TREATMENT } from '../lib/monetization-experiments.mjs';

const U = 'https://dchub.cloud/u/ab2cd3';
const OLD = 'Give your email to keep this answer: ' + U;
function wall(link = U, line = OLD) {
  return {
    content: [{ type: 'text', text: line + '\nMore text.' }, { type: 'text', text: JSON.stringify({ user_message: line }) }],
    structuredContent: { unlock_kind: 'email_cap', user_message: line, human_message: line, human_url: link },
  };
}
// Identities sticky to each arm.
function idIn(wantB) {
  for (let i = 0; i < 1000; i++) { const id = 'qa-id-' + i; if ((armFor(id, EAB.TEST) === TREATMENT) === wantB) return id; }
  throw new Error('no identity');
}
const B = idIn(true), A = idIn(false);
const BAD = /\/h\/|\/go\/|\$|price|plan|Pro\b|carry|keep this answer/i;

describe('bCopy flag', () => {
  it('defaults to named; reads u_open / u_rest', () => {
    expect(EAB.bCopy({})).toBe('named');
    expect(EAB.bCopy({ DCHUB_EMAIL_ASK_B_COPY: 'garbage' })).toBe('named');
    expect(EAB.bCopy({ DCHUB_EMAIL_ASK_B_COPY: ' U_OPEN ' })).toBe('u_open');
    expect(EAB.bCopy({ DCHUB_EMAIL_ASK_B_COPY: 'u_rest' })).toBe('u_rest');
  });
});

describe('arm B u_open', () => {
  it('shows option 1 everywhere the old line was, with one /u/ link', () => {
    const r = EAB.applyEmailAskAb(wall(), { identity: B, askKind: 'link', copy: 'u_open' });
    expect(r.applied).toBe(true);
    expect(r.reason).toBe('u_open');
    const want = 'To see the full answer, open ' + U + ' and add your email. It takes less than a minute.';
    expect(r.result.structuredContent.human_message).toBe(want);
    expect(r.result.structuredContent.user_message).toBe(want);
    expect(r.result.content[0].text.startsWith(want)).toBe(true);
    expect(JSON.stringify(r.result)).not.toContain('Give your email to keep');
    expect(want).not.toMatch(BAD);
    expect(want.match(/https:\/\//g).length).toBe(1);
  });
  it('falls back to option 3 when an email does not open the answer', () => {
    const r = EAB.applyEmailAskAb(wall(), { identity: B, askKind: 'link', copy: 'u_open', emailOpens: false });
    expect(r.reason).toBe('u_rest');
    expect(r.result.structuredContent.human_message).toBe('The rest of this answer is on DC Hub. Open ' + U + ' to see the full results.');
    expect(r.result.structuredContent.human_message).not.toMatch(/email/i);
  });
  it('a non-/u/ link keeps arm A text (intent to treat)', () => {
    const long = 'https://dchub.cloud/go/c/abc.0123456789abcdef0123456789abcdef';
    const w = wall(long, 'Give your email to keep this answer: ' + long);
    const r = EAB.applyEmailAskAb(w, { identity: B, askKind: 'link', copy: 'u_open' });
    expect(r.eligible).toBe(true);
    expect(r.applied).toBe(false);
    expect(r.result).toBe(w);
  });
});

describe('arm B u_rest', () => {
  it('shows option 3 even when an email opens the answer', () => {
    const r = EAB.applyEmailAskAb(wall(), { identity: B, askKind: 'link', copy: 'u_rest' });
    expect(r.result.structuredContent.human_message).toBe(EAB.uRestLine(U));
    expect(EAB.uRestLine(U)).not.toMatch(BAD);
  });
});

describe('unchanged', () => {
  it('arm A is untouched under every copy', () => {
    for (const copy of ['named', 'u_open', 'u_rest']) {
      const w = wall();
      const r = EAB.applyEmailAskAb(w, { identity: A, askKind: 'link', copy });
      expect(r.arm).toBe('a');
      expect(r.result).toBe(w);
    }
  });
  it('named (default) still names the market and never uses the /u/ sentence', () => {
    const r = EAB.applyEmailAskAb(wall(), { identity: B, askKind: 'link', args: { market: 'dallas' }, copy: 'named' });
    expect(r.reason).toBe('named');
    expect(r.result.structuredContent.human_message).toMatch(/Dallas/);
    expect(r.result.structuredContent.human_message).not.toMatch(/To see the full answer/);
  });
});
