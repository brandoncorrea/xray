import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, sep } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { createTestFinder, testFileMatcher } from "../src/testFiles.js"

function setupTempProject(structure) {
  const root = mkdtempSync(join(tmpdir(), "xray-test-"))
  for (const filePath of structure) {
    const full = join(root, filePath)
    mkdirSync(join(full, ".."), { recursive: true })
    writeFileSync(full, "")
  }
  return root
}

describe("findTestFiles", () => {
  let root

  function findRootFiles(sourceFile, testPatterns) {
    return createTestFinder(root, testPatterns)(sourceFile)
  }

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true })
  })

  it("finds mirror-structure .test.js file", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "tests/handlers/feed.test.js"
    ])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual(["tests/handlers/feed.test.js"])
  })

  it("finds mirror-structure .spec.js file", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "tests/handlers/feed.spec.js"
    ])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual(["tests/handlers/feed.spec.js"])
  })

  it("finds co-located .test.js file", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "src/handlers/feed.test.js"
    ])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual(["src/handlers/feed.test.js"])
  })

  // Windows allows no * in a name
  it.runIf(sep === "/")("takes a * in the name of a folder as it is", () => {
    root = setupTempProject(["sheds/old*/rake.js", "sheds/old*/rake.test.js"])
    expect(findRootFiles("sheds/old*/rake.js")).toEqual([
      "sheds/old*/rake.test.js"
    ])
  })

  it("finds co-located .spec.js file", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "src/handlers/feed.spec.js"
    ])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual(["src/handlers/feed.spec.js"])
  })

  it("finds .test.jsx and .spec.jsx extensions", () => {
    root = setupTempProject([
      "src/components/Button.jsx",
      "tests/components/Button.test.jsx",
      "tests/components/Button.spec.jsx"
    ])
    const result = findRootFiles("src/components/Button.jsx")
    expect(result).toEqual([
      "tests/components/Button.spec.jsx",
      "tests/components/Button.test.jsx"
    ])
  })

  it("returns multiple matches across conventions", () => {
    root = setupTempProject([
      "src/utils/parse.js",
      "tests/utils/parse.test.js",
      "src/utils/parse.spec.js"
    ])
    const result = findRootFiles("src/utils/parse.js")
    expect(result).toEqual([
      "src/utils/parse.spec.js",
      "tests/utils/parse.test.js"
    ])
  })

  it("returns empty array when no test files exist", () => {
    root = setupTempProject(["src/handlers/feed.js"])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual([])
  })

  it("handles files in src root (no subdirectory)", () => {
    root = setupTempProject(["src/index.js", "tests/index.test.js"])
    const result = findRootFiles("src/index.js")
    expect(result).toEqual(["tests/index.test.js"])
  })

  it("mirrors non-src directory path as-is under tests/", () => {
    root = setupTempProject(["lib/utils.js", "tests/lib/utils.test.js"])
    const result = findRootFiles("lib/utils.js")
    expect(result).toEqual(["tests/lib/utils.test.js"])
  })

  it("does not return the source file itself", () => {
    root = setupTempProject(["src/handlers/feed.test.js"])
    const result = findRootFiles("src/handlers/feed.test.js")
    expect(result).toEqual([])
  })

  it("finds .test.ts and .spec.ts files", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "tests/handlers/feed.test.ts",
      "src/handlers/feed.spec.ts"
    ])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual([
      "src/handlers/feed.spec.ts",
      "tests/handlers/feed.test.ts"
    ])
  })

  it("finds .test.tsx and .spec.tsx files", () => {
    root = setupTempProject([
      "src/components/Button.jsx",
      "tests/components/Button.test.tsx"
    ])
    const result = findRootFiles("src/components/Button.jsx")
    expect(result).toEqual(["tests/components/Button.test.tsx"])
  })

  it("finds .mts and .cts tests by every default convention", () => {
    root = setupTempProject([
      "src/server/main.mts",
      "tests/server/main.test.mts",
      "tests/server/main.spec.cts",
      "src/server/main.test.mts",
      "src/server/main.spec.cts",
      "src/server/__tests__/main.mts",
      "src/server/__tests__/main.cts",
      "spec/server/main.mts",
      "spec/server/main.cts"
    ])
    const result = findRootFiles("src/server/main.mts")
    expect(result).toEqual([
      "spec/server/main.cts",
      "spec/server/main.mts",
      "src/server/__tests__/main.cts",
      "src/server/__tests__/main.mts",
      "src/server/main.spec.cts",
      "src/server/main.test.mts",
      "tests/server/main.spec.cts",
      "tests/server/main.test.mts"
    ])
  })

  it("finds tests in __tests__ directory", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "src/handlers/__tests__/feed.js"
    ])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual(["src/handlers/__tests__/feed.js"])
  })

  it("finds tests in spec/ directory", () => {
    root = setupTempProject(["src/handlers/feed.js", "spec/handlers/feed.js"])
    const result = findRootFiles("src/handlers/feed.js")
    expect(result).toEqual(["spec/handlers/feed.js"])
  })

  it("uses custom testPatterns when provided", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "test/handlers/feed.test.js"
    ])
    const patterns = [
      "test/**/*.{test,spec}.{js,jsx,ts,tsx}",
      "**/*.{test,spec}.{js,jsx,ts,tsx}"
    ]
    const result = findRootFiles("src/handlers/feed.js", patterns)
    expect(result).toEqual(["test/handlers/feed.test.js"])
  })

  it("custom testPatterns completely replace defaults", () => {
    root = setupTempProject([
      "src/handlers/feed.js",
      "tests/handlers/feed.test.js",
      "custom/handlers/feed_test.js"
    ])
    // Only look in custom/ with _test suffix
    const patterns = ["custom/**/*_test.{js,jsx,ts,tsx}"]
    const result = findRootFiles("src/handlers/feed.js", patterns)
    expect(result).toEqual(["custom/handlers/feed_test.js"])
  })

  it("finds __tests__ files with .ts extension", () => {
    root = setupTempProject([
      "src/utils/parse.js",
      "src/utils/__tests__/parse.ts"
    ])
    const result = findRootFiles("src/utils/parse.js")
    expect(result).toEqual(["src/utils/__tests__/parse.ts"])
  })

  it("finds spec/ tests with mirror directory for non-src source", () => {
    root = setupTempProject(["lib/utils.js", "spec/lib/utils.js"])
    const result = findRootFiles("lib/utils.js")
    expect(result).toEqual(["spec/lib/utils.js"])
  })

  it("excludes the source file itself from custom pattern matches", () => {
    root = setupTempProject(["src/handlers/feed.js"])
    const patterns = ["**/*.js"]
    const result = findRootFiles("src/handlers/feed.js", patterns)
    expect(result).toEqual([])
  })

  it("fills in a folder between two **/", () => {
    root = setupTempProject(["src/feed.js", "src/checks/feed.js"])
    expect(findRootFiles("src/feed.js", ["**/checks/**/*.js"])).toEqual([
      "src/checks/feed.js"
    ])
  })

  it("takes braces in the folders of a pattern for a list", () => {
    root = setupTempProject([
      "src/feed.js",
      "checks/feed.js",
      "trials/feed.js",
      "src/quick/feed.js"
    ])
    expect(
      findRootFiles("src/feed.js", [
        "{checks,trials}/**/*.js",
        "**/{quick,slow}/*.js"
      ])
    ).toEqual(["checks/feed.js", "src/quick/feed.js", "trials/feed.js"])
  })

  it("takes a list in a list, and one name in braces for that name", () => {
    root = setupTempProject([
      "src/feed.js",
      "src/feed.test.js",
      "src/feed.spec.js",
      "src/feed.check.js"
    ])
    expect(
      findRootFiles("src/feed.js", ["{src}/*.{test,{spec,check}}.{js}"])
    ).toEqual(["src/feed.check.js", "src/feed.spec.js", "src/feed.test.js"])
  })

  it("counts what the lists of a pattern stand for, however long they are", () => {
    root = setupTempProject(["src/feed.js", "package-29/tests/feed.test.js"])
    const names = Array.from({ length: 30 }, (_, index) => `package-${index}`)
    const patterns = [`{${names}}/{test,tests}/**/*{.,-}{test,spec}.{js,ts}`]
    expect(() => testFileMatcher(patterns)).not.toThrow()
    expect(findRootFiles("src/feed.js", patterns)).toEqual([
      "package-29/tests/feed.test.js"
    ])
  })

  it("refuses a pattern that stands for more than 1000", () => {
    const numbers = Array.from({ length: 1000 }, (_, index) => index)
    const thousand = `tests/**/*{${numbers}}.js`
    const more = `tests/**/*{${numbers},1000}.js`
    for (const make of [it => createTestFinder(".", it), testFileMatcher]) {
      expect(() => make([thousand])).not.toThrow()
      expect(() => make([more])).toThrow(
        `The test pattern ${more} stands for ` +
          "more than 1000 patterns. Write fewer lists in braces."
      )
    }
  })

  it("handles pattern without **/ (literal path with wildcard name)", () => {
    root = setupTempProject(["src/handlers/feed.js", "tests/feed.test.js"])
    const patterns = ["tests/*.test.js"]
    const result = findRootFiles("src/handlers/feed.js", patterns)
    expect(result).toEqual(["tests/feed.test.js"])
  })

  function testFinds(name, sourceFile, testFiles, others = []) {
    it(name, () => {
      root = setupTempProject([sourceFile, ...testFiles, ...others])
      expect(findRootFiles(sourceFile)).toEqual(testFiles)
    })
  }

  describe("beside the src folder", () => {
    testFinds(
      "finds tests in the tests folder of a package",
      "packages/garden/src/tools/spade.ts",
      ["packages/garden/tests/tools/spade.test.ts"]
    )
    testFinds(
      "finds tests in the test folder of a package",
      "packages/garden/src/spade.ts",
      ["packages/garden/test/spade.spec.ts"]
    )
    testFinds(
      "finds tests in the test folder of the project",
      "src/tools/spade.js",
      ["test/tools/spade.test.js"]
    )
    testFinds(
      "finds tests in the spec folder of a package",
      "packages/garden/src/spade.js",
      ["packages/garden/spec/spade.js"]
    )
    testFinds(
      "finds tests of a package without a src folder",
      "packages/garden/tools/spade.ts",
      ["packages/garden/test/tools/spade.test.ts"]
    )
    testFinds("finds tests in a folder beside the file", "src/tools/spade.ts", [
      "src/tools/tests/spade.test.ts"
    ])
    testFinds(
      "finds tests in any folder that holds the file, and in the root",
      "packages/garden/src/spade.ts",
      [
        "packages/garden/tests/spade.test.ts",
        "packages/tests/garden/src/spade.test.ts",
        "tests/packages/garden/src/spade.test.ts"
      ]
    )
    testFinds(
      "finds no tests of another package, or of another file",
      "packages/garden/src/spade.ts",
      [],
      [
        "packages/shed/tests/spade.test.ts",
        "packages/garden/tests/fork.test.ts"
      ]
    )
  })

  testFinds("finds the tests of a file in the root", "spade.js", [
    "__tests__/spade.js",
    "spade.test.js",
    "tests/spade.test.js"
  ])
  testFinds(
    "takes a test in the root for none of a file in src",
    "src/spade.js",
    [],
    ["spade.test.js"]
  )
  testFinds(
    "takes no folder for a test",
    "src/spade.js",
    [],
    ["tests/spade.test.js/notes.txt"]
  )

  testFinds(
    "finds .mjs and .cjs tests by every default convention",
    "src/spade.mjs",
    [
      "spec/spade.mjs",
      "src/__tests__/spade.cjs",
      "src/spade.test.mjs",
      "test/spade.test.cjs",
      "tests/spade.spec.mjs"
    ]
  )
})

describe("testFileMatcher", () => {
  function testMatches(name, expected, files, patterns) {
    it(name, () => {
      const isTestFile = testFileMatcher(patterns)
      expect(files.filter(isTestFile)).toEqual(expected ? files : [])
    })
  }

  testMatches("knows a test by each default convention", true, [
    "tests/spade.test.js",
    "test/deep/er/spade.spec.cjs",
    "src/spade.test.mts",
    "spade.spec.mjs",
    ".shed/spade.test.js",
    "src/__tests__/spade.ts",
    "spec/tools/spade.js",
    "packages/garden/spec/spade.js"
  ])
  testMatches("knows other files for none", false, [
    "src/spade.js",
    "tests/helpers/spade.js",
    "src/spade.test.md",
    "src/latest.js",
    "src/spadeXtest.js",
    "src/my__tests__/spade.js",
    "inspec/spade.js",
    "src/spec/spade.js",
    "packages/garden/src/spec/spade.js"
  ])
  testMatches(
    "goes by the patterns it is given",
    true,
    [
      "checks/spade_check.js",
      "packages/garden/checks/deep/a_check.js",
      "one/a.js"
    ],
    ["checks/**/*_check.js", "one/*.js"]
  )
  testMatches(
    "takes what a regular expression reads otherwise as it is",
    true,
    ["checks/a(1)+[b].$c^.js", "checks/a|b.js"],
    ["checks/*(1)+[b].$c^.js", "checks/a|*.js"]
  )
  testMatches(
    "fills in every * and every list in braces",
    true,
    ["checks/a-b.slow.js", "checks/a-b.fast.ts"],
    ["checks/**/*-*.{slow,fast}.{js,ts}"]
  )
  testMatches(
    "takes a character of two code units for one",
    true,
    ["checks/🌱-a.js"],
    ["checks/🌱-*.js"]
  )
  testMatches(
    "needs what stands between two *",
    false,
    ["checks/ab.slow.js"],
    ["checks/**/*-*.slow.js"]
  )
  testMatches(
    "takes a pattern that starts with **/ for tests in any folder",
    true,
    ["src/checks/deep/a.js"],
    ["**/checks/**/*.js"]
  )
  testMatches(
    "takes braces without a list as they are",
    true,
    ["checks/{}.js"],
    ["checks/{}.js"]
  )
  testMatches(
    "takes no ? or . in a pattern for another character",
    false,
    ["checks/ab.js", "checks/a.jsx", "checks/axjs"],
    ["checks/ab?.js", "checks/a.js"]
  )
  testMatches(
    "takes a last ** for a *, since a file has only one name",
    true,
    ["checks/a.js"],
    ["checks/**"]
  )
  testMatches(
    "finds nothing further down by it",
    false,
    ["checks/deep/a.js"],
    ["checks/**"]
  )
  testMatches(
    "takes ** in a name for a *",
    true,
    ["checks-1/a.js"],
    ["checks**/a.js"]
  )
  testMatches(
    "needs all that stands before **/ as a name",
    false,
    ["checks-1/deep/a.js", "checksa.js"],
    ["checks**/a.js"]
  )
  // Trying each folder for the first of the pattern, and from there each for
  // the last, ends too, but takes longer than a test may
  testMatches("knows a file that is in very many folders", false, [
    `${"tests/".repeat(6000)}spade.js`
  ])
  testMatches(
    "goes by no other pattern then",
    false,
    ["src/spade.test.js", "one/two/a.js", "packages/one/a.js"],
    ["checks/**/*_check.js", "one/*.js"]
  )
})
