// For the tests that start processes. How long that takes depends on what
// else the computer does: such a test takes under a second on a quiet one,
// and has taken more than the suite's 5 on a busy one. So this is a time
// that only a hang takes.
export const HANG_LIMIT_MS = 60_000
