import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createFileFinder } from "../src/fileFinder.js"
import { linkFile, setupFixture } from "./helpers/fixtures.js"

const disk = vi.hoisted(() => ({ ignoresCase: false, givesLists: true }))

vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal()
  return {
    ...fs,
    statSync: (path, options) =>
      fs.statSync(
        disk.ignoresCase ? path.replace(/RAKE\.js$/, "rake.js") : path,
        options
      ),
    readdirSync: (folder, options) => {
      if (!disk.givesLists) throw new Error("EACCES: permission denied")
      return fs.readdirSync(folder, options)
    }
  }
})

describe("createFileFinder", () => {
  let shed

  beforeEach(() => {
    Object.assign(disk, { ignoresCase: false, givesLists: true })
    shed = setupFixture({ "tools/rake.js": "" })
  })

  afterEach(() => rmSync(shed, { recursive: true, force: true }))

  const isThere = path => Boolean(createFileFinder()(join(shed, path)))

  it("finds a file that is there", () => {
    expect(isThere("tools/rake.js")).toBe(true)
  })

  it.each(["tools/spade.js", "nowhere/rake.js", "tools/rake.js/rake.js"])(
    "finds no file at %s",
    path => expect(isThere(path)).toBe(false)
  )

  it("takes no folder for a file", () => {
    mkdirSync(join(shed, "tools/hoe.js"))
    expect(isThere("tools/hoe.js")).toBe(false)
  })

  it("finds a file through a link", () => {
    linkFile(join(shed, "tools/rake.js"), join(shed, "tools/link.js"))
    expect(isThere("tools/link.js")).toBe(true)
  })

  it.each([true, false])(
    "leaves it to the disk whether case counts: %s",
    ignoresCase => {
      disk.ignoresCase = ignoresCase
      const isThereAnyway = process.platform !== "linux"
      expect(isThere("tools/RAKE.js")).toBe(ignoresCase || isThereAnyway)
    }
  )

  it("finds a file in a folder that gives no list", () => {
    disk.givesLists = false
    expect(isThere("tools/rake.js")).toBe(true)
    expect(isThere("tools/spade.js")).toBe(false)
  })
})
