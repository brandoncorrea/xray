import { expect, it } from "vitest"

it("the tests run on Bun, as xray does", () => {
  expect(process.versions.bun).toBeDefined()
})
