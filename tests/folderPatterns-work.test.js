import {
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from "node:fs"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { writtenOut } from "../src/braceLists.js"
import { realPath } from "../src/fileSystem.js"
import { createFolderFinder } from "../src/folderPatterns.js"
import { createStepCounter } from "../src/stepCounter.js"
import { setupFixture } from "./helpers/fixtures.js"

vi.mock("node:fs", { spy: true })
vi.mock("../src/fileSystem.js", { spy: true })

// How much xray does to find the folders is counted here, for some and for
// twice as many, since a clock tells more of the computer than of xray
describe("the work of createFolderFinder", () => {
  let woods

  beforeEach(() => {
    woods = setupFixture({})
  })

  afterEach(() => rmSync(woods, { recursive: true, force: true }))

  function addFolders(count, nest = "nest") {
    for (let index = 0; index < count; index++) {
      mkdirSync(join(woods, `oak-${index}`, nest), { recursive: true })
    }
  }

  // Each pattern by itself, one after the other
  function workFor(...patterns) {
    vi.clearAllMocks()
    let steps = 0
    // Ends what would take for ever if something were done again and again
    const stopAtMost = createStepCounter(5_000_000)
    const findFolders = createFolderFinder(woods, (more = 1) => {
      steps += more
      stopAtMost(more)
    })
    for (const pattern of patterns) findFolders([...writtenOut(pattern)])
    return {
      steps,
      reads: readdirSync.mock.calls.length,
      asks: statSync.mock.calls.length,
      realPaths: realPath.mock.calls.length
    }
  }

  // What each pattern takes for one more folder, once the folders are read.
  // So it is without what reading them takes, or reading the pattern.
  function stepsForAFolder(...patterns) {
    const stepsAgain = () =>
      patterns.map(
        pattern => workFor(pattern, pattern).steps - workFor(pattern).steps
      )
    addFolders(20, "")
    const before = stepsAgain()
    addFolders(40, "")
    return stepsAgain().map((steps, index) => (steps - before[index]) / 20)
  }

  it("reads each folder once, however many patterns ask for it", () => {
    addFolders(10)
    expect(workFor("**").reads).toBe(21)
    expect(
      workFor("**/{1..50}", "**/x*{1..50}/..", "*/*", "**/../*", "oak-1/*")
    ).toMatchObject({ reads: 22, asks: 0, realPaths: 2 })
  })

  it("takes no more steps for more names than a folder has", () => {
    const [some, more] = stepsForAFolder("**/{1..1000}", "**/{1..2000}")
    expect(more).toBe(some)
  })

  it("takes a pattern once that a list stands for several times", () => {
    const [once, often] = stepsForAFolder("**", `**${"{,}".repeat(8)}`)
    expect(often).toBe(once)
  })

  // A way to a folder is one step, and to be there for the first time five more
  it.each([
    ["its name, and the way to it", "**", 1 + 6],
    ["the ways to it by two parts of a pattern", "**/**", 1 + 6 + 6 + (1 + 1)],
    ["its name, and what it takes to see that it does not fit", "?", 1 + 3],
    ["its name, where the pattern has more names", "{1..1000}", 1],
    [
      "that, a name in the pattern and the way to it",
      "{oak-{0..99},x}",
      1 + 1 + 6
    ]
  ])("counts for each folder %s", (_, pattern, steps) => {
    expect(stepsForAFolder(pattern)).toEqual([steps])
  })

  // To read it takes memory for each of its characters
  it("counts how long a pattern is", () => {
    const { steps } = workFor("a")
    expect(workFor("a".repeat(1000)).steps).toBe(steps + 20 * 999)
    expect(workFor(`a${"/a".repeat(1000)}`).steps).toBe(steps + 20 * 2000)
  })

  it("counts the names in a folder, and how long those of folders are", () => {
    const { steps } = workFor("**")
    for (const name of ["rake.js", "hoe.js"]) {
      writeFileSync(join(woods, name), "")
    }
    expect(workFor("**").steps).toBe(steps + 2)
    mkdirSync(join(woods, "oak"))
    const withFolder = workFor("x").steps
    renameSync(join(woods, "oak"), join(woods, "oak".repeat(10)))
    expect(workFor("x").steps).toBe(withFolder + 27)
  })

  it("takes twice the steps for twice the patterns", () => {
    const [some, more] = stepsForAFolder("**/x*{101..200}", "**/x*{101..300}")
    expect(more).toBeLessThan(2 * some)
    expect(more).toBeGreaterThan(1.9 * some)
  })

  it("takes twice the steps for twice the folders", () => {
    const pattern = "**/{*-*,nest,x{1..20}}/**"
    addFolders(20)
    const { steps } = workFor(pattern)
    addFolders(40)
    expect(workFor(pattern).steps).toBeLessThan(2 * steps)
  })

  // A bit more than twice, since the paths of deeper folders are longer
  it("takes twice the steps for folders twice as deep", () => {
    const makeDeep = depth =>
      mkdirSync(join(woods, "a/".repeat(depth)), { recursive: true })
    makeDeep(100)
    const { steps } = workFor("**/a/**")
    makeDeep(200)
    const deeper = workFor("**/a/**")
    expect(deeper).toMatchObject({ reads: 201, asks: 0, realPaths: 1 })
    expect(deeper.steps).toBeLessThan(2.5 * steps)
  })

  it("asks the disk once about a link, and goes on from its folder once", () => {
    for (const name of ["oak", "elm", "ash", "yew"]) {
      mkdirSync(join(woods, name))
      symlinkSync(woods, join(woods, name, "home"), "junction")
    }
    const { steps } = workFor("*/home/".repeat(10))
    const longer = workFor("*/home/".repeat(20), "**/home")
    expect(longer.steps).toBeLessThan(2.5 * steps)
    expect(longer).toMatchObject({ reads: 5, asks: 4, realPaths: 5 })
  })

  // Each round through the link makes the path longer
  it("counts how long the paths are", () => {
    mkdirSync(join(woods, "oak"))
    symlinkSync(woods, join(woods, "oak/home"), "junction")
    const { steps } = workFor("oak/home/".repeat(1000))
    expect(workFor("oak/home/".repeat(2000)).steps).toBeGreaterThan(3 * steps)
  })

  it("asks for names in a folder that it cannot list, but not node_modules", () => {
    addFolders(1)
    mkdirSync(join(woods, "node_modules"))
    readdirSync.mockImplementation(() => {
      throw new Error("EACCES")
    })
    try {
      expect(
        createFolderFinder(woods)(["oak-0", "elm", "node_modules", "*"]).size
      ).toBe(1)
    } finally {
      readdirSync.mockReset()
    }
  })

  it("counts a question to the disk as many steps", () => {
    addFolders(1)
    const { steps } = workFor("oak-1")
    expect(workFor("OAK-0").steps).toBeGreaterThan(steps + 90)
    expect(workFor("..").steps).toBeGreaterThan(200)
  })
})
