import { readdirSync, statSync } from "node:fs"
import { relative } from "node:path"

import { beforeEach, describe, expect, it, vi } from "vitest"

import { shownPath } from "../src/shownPath.js"
import { scanProject } from "./helpers/scanning.js"

const disk = vi.hoisted(() => ({ realPaths: [] }))

vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal()
  const native = path => {
    disk.realPaths.push(path)
    return fs.realpathSync.native(path)
  }
  return {
    ...fs,
    readdirSync: vi.fn(fs.readdirSync),
    statSync: vi.fn(fs.statSync),
    realpathSync: Object.assign(fs.realpathSync.bind(), { native })
  }
})

// What xray asks of the disk is counted here, since a clock tells more of the
// computer than of xray
describe("the work of a scan", () => {
  beforeEach(() => vi.clearAllMocks())

  function filesIn(folders, count, source) {
    const files = {}
    for (const folder of folders) {
      for (let index = 0; index < count; index++) {
        files[`${folder}/plot-${index}.ts`] = source
      }
    }
    return files
  }

  const foldersOf = count =>
    Array.from({ length: count }, (_, index) => `beds/bed-${index}`)

  // Nothing but the import itself keeps whether its package is installed
  it("finds an import once for all the files of a folder", () => {
    const asksForTrowel = count => {
      statSync.mockClear()
      scanProject({
        "package.json": "{}",
        ...filesIn(["beds"], count, "import 'trowel'\n")
      })
      return statSync.mock.calls.filter(([path]) => path.endsWith("trowel"))
        .length
    }
    expect(asksForTrowel(2)).toBeGreaterThan(0)
    expect(asksForTrowel(20)).toBe(asksForTrowel(2))
  })

  it("asks where a file really is no more often for importers in more folders", () => {
    const asksForDoor = folders => {
      disk.realPaths = []
      scanProject({
        "package.json": JSON.stringify({ workspaces: ["shed"] }),
        "shed/package.json": JSON.stringify({ name: "shed" }),
        "shed/door.ts": "",
        ...filesIn(folders, 1, "import 'shed/door'\n")
      })
      return disk.realPaths.filter(path => path.endsWith("door.ts")).length
    }
    expect(asksForDoor(foldersOf(2))).toBeGreaterThan(0)
    expect(asksForDoor(foldersOf(20))).toBe(asksForDoor(foldersOf(2)))
  })

  it("asks for a test only where its folder has one of that name", () => {
    scanProject({
      "src/rake.ts": "",
      "src/rake.test.ts": "",
      "src/tools/hoe.ts": "",
      "tests/tools/hoe.spec.ts": "",
      "tests/other.ts": ""
    })
    const [[scannedFolder]] = readdirSync.mock.calls
    const asked = statSync.mock.calls
      .map(([path]) => shownPath(relative(scannedFolder, path)))
      .filter(path => /\.(?:test|spec)\.|__tests__\//.test(path))
    expect(asked.toSorted()).toEqual([
      "src/rake.test.ts",
      "tests/tools/hoe.spec.ts"
    ])
  })

  it("reads a folder no more often for more files in it", () => {
    const readsFor = count => {
      readdirSync.mockClear()
      scanProject(filesIn(["src"], count, ""))
      return readdirSync.mock.calls.length
    }
    expect(readsFor(20)).toBe(readsFor(2))
  })
})
