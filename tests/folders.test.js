import { describe, expect, it } from "vitest"

import { alikeName } from "../src/folders.js"

describe("alikeName", () => {
  it.each([
    ["tools", "Tools"],
    ["\u00e9t\u00e9", "e\u0301te\u0301"],
    ["\u00c9", "e\u0301"],
    ["\u03c3", "\u03c2"]
  ])(
    "is the same for %s and %s, which a disk can take for one",
    (one, other) => {
      expect(alikeName(one)).toBe(alikeName(other))
    }
  )

  it("is another for other names", () => {
    expect(alikeName("tool")).not.toBe(alikeName("tools"))
    expect(alikeName("e")).not.toBe(alikeName("\u00e9"))
  })
})
