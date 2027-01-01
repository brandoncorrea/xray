import { describe, expect, it } from "vitest"

import { isInside } from "../src/scanPaths.js"

describe("isInside", () => {
  it("knows the paths that stay in a folder", () => {
    const paths = ["", "a", "a/b", "..a", "...", "a../b", "a.."]
    expect(paths.filter(isInside)).toEqual(paths)
  })

  it("knows those that lead out of it", () => {
    expect(["..", "../a", "..\\a", "/a"].filter(isInside)).toEqual([])
  })
})
