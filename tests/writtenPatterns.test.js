import { describe, expect, it, vi } from "vitest"

import { writtenOut } from "../src/braceLists.js"
import { writtenPatterns } from "../src/writtenPatterns.js"

vi.mock("../src/braceLists.js", { spy: true })

describe("writtenPatterns", () => {
  // To read them takes memory for each, before the first pattern is written
  it("reads no lists in a pattern of more than 500,000 characters", () => {
    const longest = `{a,b}${"c".repeat(499_995)}`
    const patterns = writtenPatterns([longest, `${longest}c`])
    expect(patterns.map(({ isTooLong }) => isTooLong)).toEqual([true, true])
    expect(writtenOut.mock.calls).toEqual([[longest]])
  })
})
