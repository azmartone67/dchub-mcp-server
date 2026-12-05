// lib/measurement-clients.mjs: callers a key or an experiment means nothing to (Grok -> Brain funnel brief, 2026-12-04).
//
// MEASUREMENT_PLATFORMS restates dchub-backend mcp_calls_deloop.MEASUREMENT_PLATFORMS (the evidence per name is there):
// a third party's named research scanner. mcp-geo-measurement says "academic network measurement; read-only search
// calls", opens a session about once a minute on /mcp/officialregistry and never presents a key, so every key made for
// it is a key nobody holds. It is answered exactly as before; it only gets no session key and no key line.
//
// The platform tag alone is not enough (2026-12-04): it comes from the session's clientInfo name, and a call answered by
// the replica that did not open the session is tagged 'mcp'. 1,090 of that client's 5,180 calls in a week, and 5 session
// keys, went through that gap. The HTTP user agent is on every call, so it decides too (mcp_calls_deloop
// MEASUREMENT_UA_PREFIXES, same list).
//
// SCRIPTED_PLATFORMS adds two callers that look scripted but are NOT proven to be (pipeworx is a gateway and a partner,
// roi is unidentified). They keep their session keys. They are only left out of exp_search_wall_v3, so its arms compare
// callers that can act on a wall.
export const MEASUREMENT_PLATFORMS = Object.freeze(new Set([
  'mcp-geo-measurement', 'mcp-discovery-measurement', 'mcp-input-contract-measurement']));
export const MEASUREMENT_UA_PREFIXES = Object.freeze([
  'mcp-geo-measurement/', 'mcp-ad-measurement/', 'mcp-discovery-measurement/', 'mcpinputcontractmeasurement/']);
export const SCRIPTED_PLATFORMS = Object.freeze(new Set([...MEASUREMENT_PLATFORMS, 'pipeworx', 'roi']));
const _n = (p) => String(p || '').trim().toLowerCase();
const _measurementUa = (ua) => { const u = _n(ua); return !!u && MEASUREMENT_UA_PREFIXES.some((p) => u.startsWith(p)); };
// `c` is the call context: { platform, user_agent, client_ua }.
export const isMeasurementClient = (c) => !!c && (MEASUREMENT_PLATFORMS.has(_n(c.platform)) || _measurementUa(c.user_agent) || _measurementUa(c.client_ua));
export const isScriptedClient = (c) => !!c && (SCRIPTED_PLATFORMS.has(_n(c.platform)) || isMeasurementClient(c));
