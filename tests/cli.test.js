import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { HANG_LIMIT_MS } from "./helpers/hangLimit.js"
import { NODE } from "./helpers/node.js"

const CLI = fileURLToPath(new URL("../src/cli.js", import.meta.url))
const VERSIONS = Object.getOwnPropertyDescriptor(process, "versions")

const run = vi.fn()
const loadCore = vi.fn(() => ({ run }))

function runOn(versions) {
  Object.defineProperty(process, "versions", { ...VERSIONS, value: versions })
}

describe("the xray command", () => {
  let error

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.doMock("../src/cli-core.js", loadCore)
    error = vi.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    Object.defineProperty(process, "versions", VERSIONS)
    process.exitCode = undefined
    vi.doUnmock("../src/cli-core.js")
    vi.restoreAllMocks()
  })

  // Without the wait, a config that never ends loading would exit with 0
  it("awaits run with process", async () => {
    let isDone = false
    run.mockImplementationOnce(async () => {
      await new Promise(resolve => setImmediate(resolve))
      isDone = true
    })
    await import("../src/cli.js")
    expect(run).toHaveBeenCalledExactlyOnceWith(process)
    expect(isDone).toBe(true)
  })

  async function expectRefusal(message) {
    await import("../src/cli.js")
    expect(error).toHaveBeenCalledExactlyOnceWith(message)
    expect(process.exitCode).toBe(1)
    expect(loadCore).not.toHaveBeenCalled()
  }

  it("started by Node, says that it needs Bun, and loads nothing more", async () => {
    runOn({ node: "26.15.1" })
    await expectRefusal(
      "xray runs on Bun (https://bun.com), not on Node: start it as `xray`, or as `bun xray` in a project that has it."
    )
  })

  it.each(["1.3.0", "1.4.10"])(
    "started by Bun %s, says which it needs, and loads nothing more",
    async version => {
      runOn({ bun: version })
      await expectRefusal(
        `xray needs Bun >=1.5.0, and found ${version}: update Bun.`
      )
    }
  )

  it.each(["1.5.0", "1.5.1", "1.10.0", "2.0.0"])(
    "runs on Bun %s",
    async version => {
      runOn({ bun: version })
      await import("../src/cli.js")
      expect(run).toHaveBeenCalledOnce()
      expect(error).not.toHaveBeenCalled()
    }
  )

  it.runIf(NODE)(
    "says so on stderr and exits 1 when Node starts it, which takes Node on the PATH",
    () => {
      const { status, stdout, stderr } = spawnSync(NODE, [CLI, "--version"], {
        encoding: "utf8",
        timeout: HANG_LIMIT_MS
      })
      expect(stderr).toBe(
        "xray runs on Bun (https://bun.com), not on Node: start it as `xray`, or as `bun xray` in a project that has it.\n"
      )
      expect(stdout).toBe("")
      expect(status).toBe(1)
    },
    HANG_LIMIT_MS
  )
})
