// Vitest setup (vitest.config.mjs setupFiles): stretch the short-link mint budgets for tests.
// See _shortLinkBudgetMs in server.mjs. A stub backend answers at once, but on a saturated
// runner the 1 s relay budget fired first and the answer shipped the long link (flaky
// byte-for-byte comparisons). Tests that prove the real 1 s / 1.5 s budget delete this
// variable for that test; production never reads it (VITEST is unset there).
process.env.DCHUB_TEST_SHORT_LINK_TIMEOUT_MS ??= '20000';
