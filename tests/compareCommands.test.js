import { rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { compareCommands } from "../scripts/compareCommands.js"
import { setupFixture } from "./helpers/fixtures.js"
import { HANG_LIMIT_MS } from "./helpers/hangLimit.js"

vi.setConfig({ testTimeout: HANG_LIMIT_MS })

const FOLDER = tmpdir()
const RUNS = 2
const BUSY_SECONDS = 0.1

const running = code => [process.execPath, "-e", code]

function problemsOf(commands) {
  const results = compareCommands(commands, FOLDER, RUNS)
  return Object.fromEntries(results.map(({ name, problem }) => [name, problem]))
}

describe("compareCommands", () => {
  let root

  afterEach(() => rmSync(root ?? "", { recursive: true, force: true }))

  it("gives each command's time and processor time in seconds, and its memory in megabytes", () => {
    const busy = running(
      `const end = performance.now() + ${BUSY_SECONDS * 1000}
      while (performance.now() < end);`
    )
    const begin = performance.now()
    const results = compareCommands({ first: busy, second: busy }, FOLDER, RUNS)
    const elapsedSeconds = (performance.now() - begin) / 1000
    expect(results.map(({ name }) => name)).toEqual(["first", "second"])
    for (const { seconds, cpuSeconds, megabytes } of results) {
      expect(seconds.best).toBeGreaterThanOrEqual(BUSY_SECONDS)
      expect(seconds.worst).toBeLessThan(elapsedSeconds)
      expect(cpuSeconds.best).toBeGreaterThan(BUSY_SECONDS / 100)
      expect(cpuSeconds.worst).toBeLessThan(60)
      expect(megabytes.best).toBeGreaterThan(1)
      expect(megabytes.worst).toBeLessThan(4096)
    }
  })

  it("finds no problem in commands that print the same about the folder", () => {
    const print = "console.log(process.argv.at(-1)); console.error('warning')"
    expect(
      problemsOf({ first: running(print), second: running(print) })
    ).toEqual({ first: undefined, second: undefined })
  })

  it.each([
    ["stdout", "console.log('b'); console.error('a')"],
    ["stderr", "console.log('a'); console.error('b')"]
  ])("tells of a command with another %s than the first", (stream, code) => {
    const first = running("console.log('a'); console.error('a')")
    expect(problemsOf({ first, second: running(code) })).toEqual({
      first: undefined,
      second: `another ${stream} than first`
    })
  })

  it("tells of a command that fails in one of its runs, and why", () => {
    root = setupFixture({})
    const marker = JSON.stringify(join(root, "has-run"))
    const failsOnceMore = running(
      `if (fs.existsSync(${marker})) throw "no such thing"
      fs.writeFileSync(${marker}, "")`
    )
    expect(problemsOf({ first: running("0"), second: failsOnceMore })).toEqual({
      first: undefined,
      second: expect.stringMatching(/^ended with 1: .*no such thing/s)
    })
  })
})
