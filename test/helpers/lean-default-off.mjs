// Vitest setup (vitest.config.mjs setupFiles): run every test file with Decision E's lean-list default thrown
// (DCHUB_LEAN_LIST_DEFAULT=0) unless the environment already sets it.
//
// Why: since 2026-11-28 an unnamed client on bare /mcp gets the ten-tool light list by default (lib/light-profile.mjs
// leanDefaultForUnnamed). Most suites read the canonical /mcp catalog through an unnamed test client (no clientInfo
// name, UA undici/node), so without this they would read the light list instead of the catalog they check. What
// those suites assert about the catalog is unchanged. The default itself, and every client it covers, is pinned in
// test/lean-list-default-1128.test.mjs, which clears this variable for its own run and restores it afterwards.
if (process.env.DCHUB_LEAN_LIST_DEFAULT === undefined) process.env.DCHUB_LEAN_LIST_DEFAULT = '0';
