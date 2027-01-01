import { describe, expect, it } from "vitest"

import { createStepCounter, TooManySteps } from "../src/stepCounter.js"

describe("createStepCounter", () => {
  it("stops the work at the first step over the limit", () => {
    const onStep = createStepCounter(5)
    onStep()
    onStep(4)
    expect(() => onStep()).toThrow(TooManySteps)
  })
})
