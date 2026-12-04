// pipeline-stage.mjs: a project question that names a stage the place has nothing at (Grok -> Brain 2026-12-04, #572).
//
// WHY. Midland–Odessa has one project on record, under construction. "Pipeline projects in Midland-Odessa" said so;
// "announced data center projects in Midland-Odessa" read status=announced, found none, widened to Texas and said "no
// announced pipeline projects on record; TX: 27". Both are true and they read as a contradiction.
//
// WHAT. When a stage read held to one market returns nothing, the same market is read once at every stage. If it has
// projects, they are the answer, after the plain statement that none is at the stage asked. Only a market with nothing at
// any stage falls back to its state. Pure helpers; kill switch DCHUB_PIPELINE_STAGE_RETRY=0.
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const one = (s) => (typeof s === 'string' ? s.trim() : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const STAGES = new Set(['announced', 'permitted', 'construction', 'under_construction']);

/** True when the read is a real empty answer: no row, and no total that says rows were withheld. */
const emptyRead = (p) => isObj(p) && Array.isArray(p.data) && !p.data.length && !p.error && p.success !== false
  && !((num(p.total_count) ?? num(p.total) ?? 0) > 0);

/** The same market's read with no stage filter, or null when the step is not a stage read of one market that came back empty. */
export function stageRetryArgs(step, intentClass, args, payload, env = process.env) {
  if (/^(0|false|no|off)$/i.test(one(env && env.DCHUB_PIPELINE_STAGE_RETRY))) return null;
  if (!isObj(step) || step.tool !== 'get_pipeline' || !isObj(args)) return null;
  // The classes whose answers say the stage (the capacity-sides answer labels its build side by the stage it asked for).
  if (!(step.named_pipeline || intentClass === 'project_list' || intentClass === 'facility_search')) return null;
  if (!(one(args.market_slug) || one(args.market)) || !STAGES.has(one(args.status)) || !emptyRead(payload)) return null;
  const { status: _s, ...rest } = args;
  return rest;
}

/** "announced", "under-construction": the stage as an adjective. */
export const stageWord = (s) => one(s).replace(/^(?:under_)?construction$/, 'under-construction').replace(/_/g, ' ');

/** The sentence that goes before the projects found at other stages, or ''. */
export function stageNote(entry, where) {
  const asked = isObj(entry) && isObj(entry.stage_widened) ? stageWord(entry.stage_widened.asked) : '';
  return asked ? `No ${asked} project is on record${where ? ` in ${where}` : ''}; what is there is at another stage. ` : '';
}
