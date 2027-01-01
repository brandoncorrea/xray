import { existsSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from "vitest"

import { main } from "../src/cli-core.js"
import output from "../src/output.js"
import { shownPath } from "../src/shownPath.js"
import { linkFile, setupFixture } from "./helpers/fixtures.js"

const QUERIES = [
  "--file",
  "--dependents-of",
  "--dependencies-of",
  "--tests-for"
]

describe("the file a query asks about", () => {
  let root, spy, written

  beforeAll(() => {
    root = setupFixture({
      "garden/src/spade.js": "export const spade = 1\n",
      "garden/src/shed.js":
        "import { spade } from './spade.js'\nimport './tools.json'\n",
      "garden/src/tools.json": "[]",
      "garden/tests/spade.test.js": ""
    })
    // A junction is the link that Windows lets anyone make
    symlinkSync(join(root, "garden"), join(root, "link"), "junction")
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  beforeEach(() => {
    written = undefined
    spy = vi.spyOn(output, "error")
  })

  afterEach(() => {
    spy.mockRestore()
  })

  function ask(folder, ...args) {
    const write = json => {
      written = json
    }
    return main([join(root, folder), ...args, "--compact"], { write })
  }

  const printed = () => spy.mock.calls.flat().join("")

  for (const query of QUERIES) {
    it(`${query} fails for a file that is not there`, async () => {
      expect(await ask("garden", query, "src/nope.js")).toBe(1)
      expect(printed()).toBe(
        [
          "No such file in the scan: src/nope.js\n",
          `Paths are read from ${shownPath(join(root, "garden"))}.\n`
        ].join("")
      )
      expect(written).toBeUndefined()
    })

    it(`${query} fails for an empty path, rather than give the whole index`, async () => {
      expect(await ask("garden", query, "")).toBe(1)
      expect(printed()).toContain("No such file in the scan: \n")
    })
  }

  it.each(["src/tools.json", "src\\tools.json"])(
    "says that %s is there but was not scanned",
    async path => {
      expect(await ask("garden", "--dependents-of", path)).toBe(1)
      expect(printed()).toBe(
        [
          `No such file in the scan: ${path}\n`,
          "The file is there, but the scan leaves it out: ",
          "see --include, --exclude and xray.config.js.\n"
        ].join("")
      )
    }
  )

  it("finds no file by a name every object has", async () => {
    expect(await ask("garden", "--file", "constructor")).toBe(1)
  })

  it("counts an empty path as a query, so two still conflict", async () => {
    expect(await ask("garden", "--file", "", "--tests-for", "")).toBe(1)
    expect(printed()).toMatch(/^Conflicting query flags: --file, --tests-for\./)
  })

  it("succeeds for a file that nothing imports", async () => {
    expect(await ask("garden", "--dependents-of", "src/shed.js")).toBe(0)
    expect(written).toBe("{}\n")
    expect(printed()).toBe("")
  })

  describe("by another way of writing its path", () => {
    async function expectShed(folder, path) {
      expect(await ask(folder, "--dependents-of", path)).toBe(0)
      expect(Object.keys(JSON.parse(written))).toEqual(["src/shed.js"])
    }

    it("takes an absolute path", () =>
      expectShed("garden", join(root, "garden/src/spade.js")))
    it("takes a path that starts with ./", () =>
      expectShed("garden", "./src/spade.js"))
    it("takes a path with .. and // in it", () =>
      expectShed("garden", "tests/..//src/spade.js"))
    it("takes the real path when the folder scanned is a link", () =>
      expectShed("link", join(root, "garden/src/spade.js")))
    it("takes a path with \\ in it", () =>
      expectShed("garden", ".\\src\\spade.js"))
    it("takes a path in another case exactly where the disk does", async () => {
      const path = "SRC/Spade.js"
      const isSame = existsSync(join(root, "garden", path))
      expect(await ask("garden", "--dependents-of", path)).toBe(isSame ? 0 : 1)
    })
    it("takes a path through a link to the folder scanned", () =>
      expectShed("garden", join(root, "link/src/spade.js")))
  })

  it("takes a link to a file, when both are in the index", async () => {
    const link = join(root, "garden/src/trowel.js")
    linkFile(join(root, "garden/src/spade.js"), link)
    try {
      expect(await ask("garden", "--file", "src/trowel.js")).toBe(0)
      expect(Object.keys(JSON.parse(written))).toEqual(["src/trowel.js"])
    } finally {
      rmSync(link)
    }
  })

  it("gives each query the file it found", async () => {
    const path = join(root, "garden/src/spade.js")
    await ask("garden", "--file", path)
    expect(Object.keys(JSON.parse(written))).toEqual(["src/spade.js"])
    await ask("garden", "--dependencies-of", path)
    expect(Object.keys(JSON.parse(written))).toEqual(["src/spade.js"])
    await ask("garden", "--tests-for", path)
    expect(JSON.parse(written)).toEqual(["tests/spade.test.js"])
  })
})

describe("warnings about lists that may be short", () => {
  let root, spy

  beforeAll(() => {
    root = setupFixture({ "main.js": "import(name)\n" })
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  beforeEach(() => {
    spy = vi.spyOn(output, "error")
  })

  afterEach(() => {
    spy.mockRestore()
  })

  it("are left out when --files-only asks only what files there are", async () => {
    expect(await main([root, "--files-only"], { write() {} })).toBe(0)
    expect(spy).not.toHaveBeenCalled()
  })

  it("are given when --files-only shortens the answer to a query", async () => {
    const args = [root, "--dependents-of", "main.js", "--files-only"]
    expect(await main(args, { write() {} })).toBe(0)
    expect(spy).toHaveBeenCalledOnce()
  })
})
