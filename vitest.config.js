import { defineConfig } from "vitest/config"

// The integration tests have a config of their own,
// vitest.integration.config.js
export default defineConfig({
  test: {
    include: ["tests/*.test.js"],
    globals: false,
    globalSetup: ["./tests/globalSetup.js"],
    setupFiles: ["./tests/setup.js"],
    fileParallelism: true,
    testTimeout: 5000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.js"],
      reporter: ["text", "lcov", "json-summary"],
      reportsDirectory: "./reports/coverage"
    }
  }
})
