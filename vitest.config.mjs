import { configDefaults, defineConfig } from "vitest/config";

// Timing-bound files run alone, after the rest of the suite (see `projects` below).
const SUITE = ["test/**/*.{test,spec}.?(c|m)[jt]s?(x)"];
const ISOLATED_TIMING = ["test/planner-528-e2e.test.mjs", "test/plan-step-timeout-continue-1128.test.mjs"];

// The repo's vitest suite lives in test/. The sdk/ packages ship their own
// runners (Python pytest, Node `node --test`), so scope collection to test/**
// to keep them out of the vitest run.
export default defineConfig({
  test: {
    // include is set per project (see `projects`): extends:true concatenates
    // arrays, so a root include would pull the whole suite into every project.
    // Live-prod suites (mcp, regression) sign their probes to dchub.cloud when
    // WEB_BOT_AUTH_PRIVATE_JWK is set; a no-op otherwise.
    setupFiles: ["./lib/web-bot-auth-preload.mjs", "./test/setup-short-link-budget.mjs"],
    // ★2026-09-04 — the 5s default is not a timeout, it is a load meter.
    // 158 files run in parallel across 14 workers and several of them import
    // server.mjs (19k lines) more than once per test via vi.resetModules(), at
    // ~1s per re-evaluation when the box is saturated. Tests that take 2.5-5s
    // when measured alone therefore cross 5s under the suite and fail as
    // timeouts — a failure that says nothing about the code under test and
    // lands in the same by-name failure diff the repo uses to clear a change.
    // Measured on main: test/anon-hard-wall.test.mjs timed out at 5000ms in 3
    // of 3 full-suite runs, passing 10/10 on its own.
    //
    // This is a hang detector, not an assertion: nothing is weakened by giving
    // it room. A genuinely hung test still fails, 25s later.
    testTimeout: 30_000,
    // beforeAll/afterAll hooks bind ports and import server.mjs, so they need
    // the same headroom for the same reason.
    hookTimeout: 30_000,
    // ★2026-11-12 — vitest 5 turns fsModuleCache on by default and never
    // prunes it. Each run writes the transformed server.mjs (~13 MB) under a
    // new content hash in node_modules/.vitest-cache, so every edit leaves a
    // copy behind. Measured on the owner's Mac: 49 GB in this checkout and
    // 46 GB in one worktree, 104 GB across seven, after two weeks on vitest 5.
    // server.mjs changes on nearly every run, so the cache rarely hits anyway.
    fsModuleCache: false,
    // ★2026-11-28 — console output goes straight to the worker's stdout
    // instead of over vitest's worker RPC. server.mjs keeps logging from
    // background work ([tool-error], [MCP] DELETE close failed, ...) after a
    // test file's last test returns; with interception on, each of those logs
    // is an `onUserConsoleLog` RPC, and one still in flight when the worker
    // tears down is rejected as
    //   EnvironmentTeardownError: Closing rpc while "onUserConsoleLog" was pending
    // which vitest counts as "1 error" and exits 1 with every test passed.
    // Measured: 11 of the last 17 failed MCP smoke runs (7 of them on main
    // push) failed on that alone, from a different file each time.
    // Real unhandled errors and rejections still fail the run: only the log
    // transport changes. Cost: logs are no longer prefixed with their test.
    disableConsoleIntercept: true,
    // ★2026-12-02 — planner-528-e2e D1 asserts a wall-clock bound (a slow step
    // ends under 6.5 s). On a full-suite smoke run (any MR that touches
    // vitest.config.mjs runs every file, not the selected subset) the parallel
    // workers starve its event loop: mcp!19 measured 6594, 7045 and 6982 ms in
    // three runs, against ~5.1 s alone. The bound is unchanged; the file just
    // runs in its own group after every other file has finished (groupOrder 1),
    // so nothing competes with it.
    // plan-step-timeout-continue-1128 asserts the same kind of bound (the plan ends
    // under 8 s): in mcp!22 its 1.5 s step timer fired at 8.14 s on a full-suite
    // shard, against ~1.7 s alone. Each file gets its own groupOrder, so they also never
    // run beside each other (maxWorkers: 1 would not do it: VITEST_MAX_WORKERS overrides it).
    projects: [
      { extends: true, test: { name: "suite", include: SUITE, exclude: [...configDefaults.exclude, ...ISOLATED_TIMING] } },
      ...ISOLATED_TIMING.map((file, i) => ({ extends: true, test: { name: `isolated-timing-${i + 1}`, include: [file], sequence: { groupOrder: i + 1 } } })),
    ],
  },
});
