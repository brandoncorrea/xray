import { describe, expect, it, vi } from "vitest"

import { isFile, isFolder } from "../src/fileSystem.js"
import { filterIndex } from "../src/filter.js"
import { scanProject } from "./helpers/scanning.js"

vi.mock("../src/fileSystem.js", { spy: true })

describe("scan on the tests of a file", () => {
  it("lists the tests that import it, whatever they are called", () => {
    const { index } = scanProject({
      "src/spade.js": "",
      "test/digging.test.js": "import '../src/spade.js'\n",
      "test/spade.test.js": "await import('../src/spade.js')\n",
      "test/support/garden.js": "import '../../src/spade.js'\n"
    })
    expect(index["src/spade.js"].tests).toEqual([
      "test/digging.test.js",
      "test/spade.test.js"
    ])
  })

  it("lists tests of another package that import it by name", () => {
    const { index } = scanProject({
      "package.json": '{ "workspaces": ["packages/*"] }',
      "packages/tools/package.json":
        '{ "name": "tools", "exports": { "./*": "./src/*.ts" } }',
      "packages/tools/src/spade.ts": "",
      "packages/web/test/page.test.ts": "import 'tools/spade'\n"
    })
    expect(index["packages/tools/src/spade.ts"].tests).toEqual([
      "packages/web/test/page.test.ts"
    ])
  })

  it("goes by the testPatterns of the config", () => {
    const { index } = scanProject(
      {
        "src/spade.js": "",
        "checks/digging_check.js": "import '../src/spade.js'\n",
        "test/digging.test.js": "import '../src/spade.js'\n"
      },
      { config: { testPatterns: ["checks/**/*_check.js"] } }
    )
    expect(index["src/spade.js"].tests).toEqual(["checks/digging_check.js"])
  })

  it("gives --tests-for the tests that reach a file through others", () => {
    const { index } = scanProject({
      "src/spade.js": "",
      "src/shed.js": "import './spade.js'\n",
      "test/support/garden.js": "import '../../src/shed.js'\n",
      "test/planting.test.js": "import './support/garden.js'\n",
      "test/weather.test.js": ""
    })
    expect(filterIndex({ testsFor: "src/spade.js" }, index)).toEqual([
      "test/planting.test.js"
    ])
  })

  describe("by a name that looks like a pattern", () => {
    const NAMES = [
      "{a,b}",
      "{a",
      "[ab]",
      "(a)",
      "!a",
      "a$&b",
      "a$'b",
      "a.b",
      "^a+$"
    ]
    for (const name of NAMES) {
      it(`finds that of a file called ${name}, and not of another`, () => {
        const { index } = scanProject({
          [`src/${name}.js`]: "",
          [`tests/${name}.test.js`]: "",
          "tests/a.test.js": ""
        })
        expect(index[`src/${name}.js`].tests).toEqual([`tests/${name}.test.js`])
      })
      it(`finds those of a file in a folder called ${name}, and not in another`, () => {
        const { index } = scanProject({
          [`src/${name}/spade.js`]: "",
          [`src/${name}/spade.test.js`]: "",
          [`tests/${name}/spade.test.js`]: "",
          "tests/a/spade.test.js": ""
        })
        expect(index[`src/${name}/spade.js`].tests).toEqual([
          `src/${name}/spade.test.js`,
          `tests/${name}/spade.test.js`
        ])
      })
    }

    // These count lookups, since a clock tells more of the computer than of
    // xray. Each {a,b} that is taken for a list doubles them: with ten the
    // test fails, where with twenty it would never end.
    const LISTS = "{a,b}".repeat(10)
    it("looks for no more files than for another name", () => {
      expect(lookupsFor(`src/${LISTS}.js`)).toBe(lookupsFor("src/spade.js"))
    })
    it("looks for no more files than for another folder", () => {
      expect(lookupsFor(`src/${LISTS}/hoe.js`)).toBe(
        lookupsFor("src/lib/hoe.js")
      )
    })

    function lookupsFor(file) {
      vi.clearAllMocks()
      scanProject({ [file]: "" })
      return isFile.mock.calls.length + isFolder.mock.calls.length
    }
  })

  it("looks once for a folder that many files may have their tests in", () => {
    vi.clearAllMocks()
    scanProject({ "src/hoe.js": "", "src/rake.js": "", "src/spade.js": "" })
    const folders = isFolder.mock.calls.map(([folder]) => folder)
    expect(folders).toEqual([...new Set(folders)])
  })
})
