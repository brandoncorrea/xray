import { createVitestRunner, mutators } from "@bwawan/mutagen"

export default {
  mutators: mutators.javascript,
  include: ["src/**/*.js"],
  testInclude: ["tests/**/*.test.js"],
  createRunner: (sourceFile, opts = {}) =>
    createVitestRunner(sourceFile, {
      config: "vitest.config.js",
      ...opts
    }),
  // Only for a mutant that never ends. Mutagen counts one that takes longer as
  // killed, so this is far more than the tests take on a busy computer.
  timeout: 120000,
  reportDir: "reports/mutation"
}
