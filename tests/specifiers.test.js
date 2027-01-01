import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { describe, expect, it } from "vitest"

import {
  comesWithRuntime,
  isAlias,
  isDeclaration,
  isTypeScriptSource,
  pathGiven,
  readingsOf
} from "../src/specifiers.js"

function testKnows(name, isOne, yes, no) {
  it(name, () => {
    expect([...yes, ...no].filter(isOne)).toEqual(yes)
  })
}

describe("what a specifier is", () => {
  testKnows(
    "an alias, by a start that no package can have",
    isAlias,
    ["@/lib", "~lib", "~/lib", "#lib"],
    ["@shop/lib", "lib/@/a", "lib~a", "lib#a"]
  )
  testKnows(
    "a module of the runtime, by its name or its scheme",
    comesWithRuntime,
    ["fs", "node:fs", "bun", "bun:test", "web3:x", "HTTPS://example.com/x.js"],
    ["tools", "tools/a:b", "tools/icons:home", "3d:x", "x:y"]
  )
  testKnows(
    "a declaration",
    isDeclaration,
    ["a.d.ts", "a.d.mts", "a.d.cts"],
    ["a.ts", "ad.ts", "a.d.tsx", "a.d.ts.map"]
  )
  testKnows(
    "a source in TypeScript",
    isTypeScriptSource,
    ["a.ts", "a.tsx", "a.mts", "a.cts"],
    ["a.d.ts", "a.js", "a.ts.snap", "ats"]
  )
})

describe("the path a specifier gives", () => {
  const folder = resolve("/shop/src")

  function testPath(specifier, path) {
    it(`is ${path} from the importer's folder for ${specifier}`, () => {
      expect(pathGiven(specifier, folder)).toBe(join(folder, path))
    })
  }

  testPath("./a", "a")
  testPath(".", "./")
  testPath("../..", "../../")
  testPath("./a.", "a.")
  testPath("./a..", "a..")

  it("is that of a file: URL, in upper or lower case", () => {
    const { href } = pathToFileURL(join(folder, "a b.js"))
    expect(pathGiven(href.replace("file:", "FILE:"), "/")).toBe(
      join(folder, "a b.js")
    )
  })

  it("is none for a name, or for no proper URL", () => {
    for (const specifier of ["a./b", "a../b", "file://[", "file:///a%2Fb"]) {
      expect(pathGiven(specifier, folder)).toBeUndefined()
    }
  })
})

describe("what a specifier may stand for", () => {
  function testReadings(specifier, readings) {
    it(`takes ${specifier} for ${readings.join(" and ")}`, () => {
      expect(readingsOf(specifier)).toEqual(readings)
    })
  }

  testReadings("./a", ["./a"])
  testReadings("./a?b#c", ["./a?b#c", "./a"])
  testReadings("#a#b", ["#a#b", "#a"])
  testReadings("##a", ["##a", "#"])
  testReadings("./a%20b", ["./a%20b", "./a b"])
  testReadings("./100%", ["./100%"])
})
