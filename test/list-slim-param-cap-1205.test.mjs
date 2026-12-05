// 2026-12-05: the wire list cuts parameter text to 140 characters (was 240) so each call that carries
// tools/list costs fewer tokens. Enum legends and SLIM_PARAM_LONG keep 240.
import { describe, it, expect } from 'vitest';
import { slimTool, SLIM_PARAM_DESC_MAX, SLIM_PARAM_ENUM_DESC_MAX, SLIM_PARAM_LONG } from '../lib/list-slim.mjs';

const long = 'Alpha beta gamma delta. '.repeat(20);
const tool = (name, props) => ({ name, description: 'Use this when testing.', inputSchema: { type: 'object', properties: props } });

describe('wire parameter text cap', () => {
  it('a plain parameter is cut to SLIM_PARAM_DESC_MAX', () => {
    const d = slimTool(tool('x', { q: { type: 'string', description: long } })).inputSchema.properties.q.description;
    expect(SLIM_PARAM_DESC_MAX).toBe(140);
    expect(d.length).toBeLessThanOrEqual(SLIM_PARAM_DESC_MAX);
    expect(d.length).toBeGreaterThan(SLIM_PARAM_DESC_MAX * 0.5);
  });
  it('an enum parameter keeps its legend up to SLIM_PARAM_ENUM_DESC_MAX', () => {
    const d = slimTool(tool('x', { c: { type: 'string', enum: ['a', 'b'], description: long } })).inputSchema.properties.c.description;
    expect(d.length).toBeGreaterThan(SLIM_PARAM_DESC_MAX);
    expect(d.length).toBeLessThanOrEqual(SLIM_PARAM_ENUM_DESC_MAX);
  });
  it('a SLIM_PARAM_LONG parameter keeps the longer cap; the same name on another tool does not', () => {
    expect(SLIM_PARAM_LONG.has('site_selection_canvas.verdict')).toBe(true);
    const kept = slimTool(tool('site_selection_canvas', { verdict: { type: 'string', description: long } })).inputSchema.properties.verdict.description;
    const other = slimTool(tool('rank_markets', { verdict: { type: 'string', description: long } })).inputSchema.properties.verdict.description;
    expect(kept.length).toBeGreaterThan(SLIM_PARAM_DESC_MAX);
    expect(other.length).toBeLessThanOrEqual(SLIM_PARAM_DESC_MAX);
  });
  it('names, types, enums and required are untouched', () => {
    const t = { name: 'x', description: 'd', inputSchema: { type: 'object', required: ['c'], properties: { c: { type: 'string', enum: ['a'], default: 'a', description: long } } } };
    const s = slimTool(t).inputSchema;
    expect(s.required).toEqual(['c']);
    expect(s.properties.c.enum).toEqual(['a']);
    expect(s.properties.c.default).toBe('a');
    expect(s.properties.c.type).toBe('string');
  });
});
