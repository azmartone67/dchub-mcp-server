// Grok -> Brain key retention 2026-12-09, fix 1 (DCHUB_UNLOCK_KEEP_LINE, default OFF): the wall's one email line says what
// the email keeps in the next chat. CONTROL: flag off, the line is exactly today's; the licence line never changes.
import { describe, it, expect, afterEach } from 'vitest';
import { relayHumanMessage, promisesIn, UNLOCK_KEEP_CLAUSE } from '../lib/wall-relay-everywhere.mjs';
import { NOTE_F_WORDS, KEY_KEEPS } from '../lib/continuity-ask.mjs';

afterEach(() => { delete process.env.DCHUB_UNLOCK_KEEP_LINE; });
const args = { tool: 'analyze_site', link: 'https://dchub.cloud/u/AbC', unlock: 'email', sessionBound: true };

describe('the email line', () => {
  it('flag on: names what the key keeps, once, keeps the unlock promise, link last', () => {
    process.env.DCHUB_UNLOCK_KEEP_LINE = '1';
    const l = relayHumanMessage(args);
    expect(l.split(KEY_KEEPS).length - 1).toBe(1);
    expect(l).toContain('in your next chat: https://dchub.cloud/u/AbC');
    expect(l.endsWith('https://dchub.cloud/u/AbC')).toBe(true);
    expect(promisesIn(l)).toEqual(['email', 'session']);
    expect(NOTE_F_WORDS.test(UNLOCK_KEEP_CLAUSE)).toBe(false);
  });
  it('CONTROL flag off: today\'s line', () => {
    expect(relayHumanMessage(args)).toBe('Your AI assistant got a preview of analyze_site from DC Hub. An email on this page opens '
      + 'the full answer, and this session’s next analyze_site call returns it: https://dchub.cloud/u/AbC');
  });
  it('CONTROL the licence line is untouched by the flag', () => {
    const off = relayHumanMessage({ ...args, unlock: 'licence' });
    process.env.DCHUB_UNLOCK_KEEP_LINE = '1';
    expect(relayHumanMessage({ ...args, unlock: 'licence' })).toBe(off);
  });
});
