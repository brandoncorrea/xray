import { spawnSync } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, utimesSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import giveRunItsFolder from "./globalSetup.js"
import { setupFixture } from "./helpers/fixtures.js"

const HOUR_MS = 60 * 60 * 1000

describe("the temporary folder of a run", () => {
  let temporary, endRun

  beforeEach(() => {
    temporary = setupFixture({})
    for (const name of ["TMPDIR", "TEMP", "TMP"]) vi.stubEnv(name, temporary)
  })

  afterEach(() => {
    endRun?.()
    vi.unstubAllEnvs()
    rmSync(temporary, { recursive: true, force: true })
  })

  it("holds all that the run writes, and goes at its end", () => {
    endRun = giveRunItsFolder()
    const [folder, ...others] = readdirSync(temporary)
    expect(others).toEqual([])
    expect(tmpdir()).toBe(join(temporary, folder))
    endRun()
    endRun = undefined
    expect(readdirSync(temporary)).toEqual([])
    expect(tmpdir()).toBe(temporary)
  })

  function makeFolder(name, ageInHours) {
    const folder = join(temporary, name)
    mkdirSync(join(folder, "src"), { recursive: true })
    const changed = new Date(Date.now() - ageInHours * HOUR_MS)
    utimesSync(folder, changed, changed)
  }

  it("replaces those of runs that were killed a day ago, and no others", () => {
    const { pid: ended } = spawnSync(process.execPath, ["--version"])
    makeFolder(`xray-tests-${ended}-old`, 25)
    makeFolder(`xray-tests-${ended}-new`, 23)
    makeFolder(`xray-tests-${process.pid}-old`, 25)
    makeFolder("xray-tests-old", 25)
    makeFolder("garden", 25)
    const others = readdirSync(temporary).filter(
      name => name !== `xray-tests-${ended}-old`
    )
    endRun = giveRunItsFolder()
    const own = tmpdir().slice(temporary.length + 1)
    expect(readdirSync(temporary).toSorted()).toEqual(
      [own, ...others].toSorted()
    )
  })
})
