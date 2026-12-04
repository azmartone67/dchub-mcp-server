// lib/measurement-clients.mjs: callers a key or an experiment means nothing to (Grok -> Brain funnel brief, 2026-12-04).
//
// MEASUREMENT_PLATFORMS restates dchub-backend mcp_calls_deloop.MEASUREMENT_PLATFORMS (the evidence per name is there):
// a third party's named research scanner. mcp-geo-measurement says "academic network measurement; read-only search
// calls", opens a session about once a minute on /mcp/officialregistry and never presents a key, so every key made for
// it is a key nobody holds. It is answered exactly as before; it only gets no session key and no key line.
//
// SCRIPTED_PLATFORMS adds two callers that look scripted but are NOT proven to be (pipeworx is a gateway and a partner,
// roi is unidentified). They keep their session keys. They are only left out of exp_search_wall_v3, so its arms compare
// callers that can act on a wall.
export const MEASUREMENT_PLATFORMS = Object.freeze(new Set(['mcp-geo-measurement']));
export const SCRIPTED_PLATFORMS = Object.freeze(new Set([...MEASUREMENT_PLATFORMS, 'pipeworx', 'roi']));
const _n = (p) => String(p || '').trim().toLowerCase();
export const isMeasurementClient = (platform) => MEASUREMENT_PLATFORMS.has(_n(platform));
export const isScriptedClient = (platform) => SCRIPTED_PLATFORMS.has(_n(platform));
