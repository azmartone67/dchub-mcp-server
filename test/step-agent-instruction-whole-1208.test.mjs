// Grok QA 2026-12-08: execute_plan step previews on /mcp/chatgpt carried agent_instruction "Do…": the step slim cut
// the instruction at its 100-character pass. A string agent_instruction now rides whole; other long strings still cut.
import { describe, it, expect } from 'vitest';
import { _slimStepResult, PARTIAL_RESULTS_LINE } from '../server.mjs';

const big = () => ({
  cite_as: 'DC Hub (dchub.cloud) — PARTIAL preview, 3 of 143 shown',
  agent_instruction: PARTIAL_RESULTS_LINE,
  rows: Array.from({ length: 60 }, (_, i) => ({ name: 'Row ' + i, note: 'x'.repeat(900) })),
  blurb: 'y'.repeat(5000),
  // 60 long fields: only the 100-character pass fits the budget, the pass that cut the instruction live.
  ...Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['f' + i, 'z'.repeat(500)])),
});

describe('step slim keeps agent_instruction whole', () => {
  it('keeps the sentence and still cuts other long strings', () => {
    const out = _slimStepResult(big(), 'get_market_dcpi_rank', 6000);
    expect(out.truncated).toBe(true);
    expect(out.agent_instruction).toBe(PARTIAL_RESULTS_LINE);
    expect(out.truncation.string_cap_chars).toBe(100);
    expect(out.blurb.length).toBeLessThan(200);
    expect(out.rows.length).toBeLessThan(60);
  });
  it('kill switch DCHUB_STEP_AGENT_INSTRUCTION_WHOLE=0 restores the old cut (the byte-for-byte wall tests use it)', () => {
    const prev = process.env.DCHUB_STEP_AGENT_INSTRUCTION_WHOLE;
    process.env.DCHUB_STEP_AGENT_INSTRUCTION_WHOLE = '0';
    try {
      const out = _slimStepResult(big(), 'get_market_dcpi_rank', 6000);
      expect(out.agent_instruction).not.toBe(PARTIAL_RESULTS_LINE);
      expect(out.agent_instruction.length).toBeLessThan(PARTIAL_RESULTS_LINE.length);
    } finally { if (prev === undefined) delete process.env.DCHUB_STEP_AGENT_INSTRUCTION_WHOLE; else process.env.DCHUB_STEP_AGENT_INSTRUCTION_WHOLE = prev; }
  });
});
