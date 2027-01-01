import { describe, expect, it, vi } from "vitest"

vi.mock("../src/cli-core.js", () => ({
  run: vi.fn(async () => {})
}))

import { run } from "../src/cli-core.js"

describe("cli.js entry point", () => {
  // Without the wait, a config that never ends loading would exit with 0
  it("awaits run with process", async () => {
    let isDone = false
    run.mockImplementationOnce(async () => {
      await new Promise(resolve => setImmediate(resolve))
      isDone = true
    })
    await import("../src/cli.js")
    expect(run).toHaveBeenCalledWith(process)
    expect(isDone).toBe(true)
  })
})
