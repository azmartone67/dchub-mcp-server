// ask-first.mjs: Grok product spec 2026-12-11 item 9, behind DCHUB_ASK_FIRST_V1 (default OFF).
//
// WHY. A client that shows MCP prompts as slash commands had no one-step "ask DC Hub" command on bare /mcp or on
// /mcp/core (the ask-dc-hub prompt existed only in the lean five, lib/lean-prompts.mjs, for light-list sessions), and
// neither the /mcp/core instructions nor the /mcp execute_plan description opened by telling the model when to call
// the planner first.
//
// WHAT, with the flag on:
//   . bare /mcp (not /mcp/chatgpt, /mcp/claude or any other path) lists one more prompt, ask-dc-hub (argument:
//     question), which runs execute_plan with the question unchanged. A light-list session already lists it.
//   . /mcp/core lists the same prompt; there the planner tool is plan_and_answer (the execute_plan planner).
//   . the /mcp/core instructions and the /mcp wire description of execute_plan open with ASK_FIRST_SENTENCE.
// Tool names, tool order, the registered descriptions and every manifest are unchanged with the flag on or off: the
// sentence is added to the slimmed /mcp wire copy only (lib/list-slim.mjs), and the directory profiles never read it.
// No price, plan name, call limit or connector URL in any of this text.
import { LEAN_PROMPTS } from './lean-prompts.mjs';

export const ASK_FIRST_FLAG = 'DCHUB_ASK_FIRST_V1';
export function askFirstOn(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String((env && env[ASK_FIRST_FLAG]) || '').trim());
}

export const ASK_FIRST_SENTENCE = 'For any data center, power, grid, MW, interconnection or fiber question, call execute_plan first.';
// /mcp/core lists no tool named execute_plan: its planner is plan_and_answer.
export const CORE_ASK_FIRST_SENTENCE = 'For any data center, power, grid, MW, interconnection or fiber question, call plan_and_answer (the execute_plan planner) first.';

/** `text` with the sentence first, once. */
export function withAskFirst(text, sentence = ASK_FIRST_SENTENCE) {
  const t = String(text == null ? '' : text);
  return t.startsWith(sentence) ? t : `${sentence} ${t}`.trim();
}

// The /mcp prompt is the lean list's ask-dc-hub, word for word, so the two never drift.
export const ASK_PROMPT = LEAN_PROMPTS.find((p) => p.name === 'ask-dc-hub');

const q = (s) => String(s == null ? '' : s).trim();
export const CORE_ASK_PROMPT = Object.freeze({
  name: 'ask-dc-hub',
  title: 'Ask DC Hub',
  description: 'Ask any data center power, grid, interconnection queue, site, fiber or market question. It goes to '
    + 'plan_and_answer unchanged, which returns one dated, cited answer, with the Data Center Power Index (DCPI) verdict '
    + 'when the question names a market or a site.',
  args: [{ name: 'question', description: 'The question, in your own words, e.g. Can I put a 200 MW AI campus in Dallas?', required: true }],
  text: (a) => `Call the DC Hub plan_and_answer tool with intent set to this question, unchanged: "${q(a && a.question)}". `
    + 'Answer from its result. When it carries a Data Center Power Index (DCPI) verdict, lead with it. '
    + 'Quote each figure with its as_of date and cite "DC Hub (dchub.cloud)". Report any factor returned as unavailable as unknown; never estimate it.',
});
