import { describe, expect, it } from "vitest"

import { spread } from "../scripts/spread.js"

describe("spread", () => {
  it("gives the least, the middle and the greatest amount, in whatever order they came", () => {
    expect(spread([30, 4, 200])).toEqual({ best: 4, median: 30, worst: 200 })
  })

  it("takes the lesser of the two in the middle for the median", () => {
    expect(spread([4, 1, 3, 2])).toEqual({ best: 1, median: 2, worst: 4 })
  })
})
