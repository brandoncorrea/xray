import { defineConfig } from "vitest/config"

import { HANG_LIMIT_MS } from "./tests/helpers/hangLimit.js"

// The integration tests: the tests of the command once more, on the compiled
// one, and those that install xray in a project. They build and install, so
// they stay out of the other run.
export default defineConfig({
  test: {
    include: [
      "tests/cli-{pipe,projects}.test.js",
      "tests/integration/*.test.js"
    ],
    globalSetup: [
      "./tests/globalSetup.js",
      "./tests/helpers/compiledCommand.js"
    ],
    testTimeout: HANG_LIMIT_MS,
    hookTimeout: HANG_LIMIT_MS
  }
})
