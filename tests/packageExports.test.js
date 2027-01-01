import { describe, expect, it } from "vitest"

import { exportTargets, importTargets } from "../src/packageExports.js"

describe("exportTargets", () => {
  function testTargets(name, exports, subpath, expected) {
    it(name, () => {
      expect(exportTargets(exports, subpath)).toEqual(expected)
    })
  }

  describe("for the package itself", () => {
    testTargets("reads a string", "./src/index.ts", ".", ["./src/index.ts"])
    testTargets("reads the . entry", { ".": "./a.js", "./b": "./b.js" }, ".", [
      "./a.js"
    ])
    testTargets(
      "reads conditions without a . entry",
      { types: "./a.d.ts", import: "./a.js" },
      ".",
      ["./a.d.ts", "./a.js"]
    )
    testTargets(
      "reads no condition beside subpaths, a mixture that Node refuses",
      { "./b": "./b.js", import: "./a.js" },
      ".",
      []
    )
    testTargets("finds nothing without a . entry", { "./b": "./b.js" }, ".", [])
  })

  describe("for a subpath", () => {
    testTargets("reads its entry", { "./b": "./src/b.js" }, "./b", [
      "./src/b.js"
    ])
    testTargets(
      "finds nothing when the package exports only itself",
      "./src/index.ts",
      "./b",
      []
    )
    testTargets(
      "finds nothing for a subpath it leaves out",
      { ".": "./a.js", "./b": "./b.js" },
      "./c",
      []
    )
    testTargets(
      "finds nothing for a name every object has",
      { "./b": "./b.js" },
      "constructor",
      []
    )
  })

  describe("by a pattern", () => {
    testTargets(
      "fills in every * of the target",
      { "./*": "./src/*/*.ts" },
      "./rules",
      ["./src/rules/rules.ts"]
    )
    testTargets(
      "lets * stand for folders",
      { "./*": "./src/*.ts" },
      "./math/lerp",
      ["./src/math/lerp.ts"]
    )
    testTargets(
      "takes away what follows the *",
      { "./*.js": "./src/*.ts" },
      "./rules.js",
      ["./src/rules.ts"]
    )
    testTargets(
      "needs what goes before the *",
      { "./math/*": "./src/*.ts" },
      "./rules",
      []
    )
    testTargets(
      "needs what follows the *",
      { "./*.js": "./src/*.ts" },
      "./rules.css",
      []
    )
    testTargets(
      "lets * stand for nothing, as TypeScript does",
      { "./rules*": "./src/rules*.ts" },
      "./rules",
      ["./src/rules.ts"]
    )
    testTargets(
      "follows TypeScript's match and Node's when that makes them differ",
      { "./rules*": "./a*.ts", "./*": "./src/*.ts" },
      "./rules",
      ["./a.ts", "./src/rules.ts"]
    )
    testTargets(
      "takes a key with two * for no pattern",
      { "./*/*": "./src/*.ts", "./a*b*c": "./c.ts" },
      "./a/b/b",
      []
    )
    testTargets(
      "counts no character twice",
      { "./aba*ba": "./src/*.ts" },
      "./aba",
      []
    )
    testTargets(
      "gives no character to both sides of the *",
      { "./ab*b": "./a/*.js", "./*": "./b/*.js" },
      "./ab",
      ["./b/ab.js"]
    )
    testTargets(
      "prefers an exact entry",
      { "./*": "./src/*.ts", "./rules": "./rules.js" },
      "./rules",
      ["./rules.js"]
    )
    testTargets(
      "prefers the longest part before the *",
      { "./*": "./a/*.js", "./math/*": "./b/*.js", "./m*": "./c/*.js" },
      "./math/lerp",
      ["./b/lerp.js"]
    )
    testTargets(
      "prefers it to a longer key",
      { "./*.js": "./a/*.js", "./m*": "./b/*" },
      "./math.js",
      ["./b/ath.js"]
    )
    testTargets(
      "then prefers the longest key",
      { "./*": "./a/*.js", "./*.js": "./b/*.js" },
      "./lerp.js",
      ["./b/lerp.js"]
    )
    for (const [order, [first, second]] of [
      ["short to long", ["./x*js", "./x*.js"]],
      ["long to short", ["./x*.js", "./x*js"]]
    ]) {
      testTargets(
        `prefers it when they are written ${order}`,
        { [first]: `./${first.length}/*`, [second]: `./${second.length}/*` },
        "./xa.js",
        ["./7/a"]
      )
    }
    testTargets(
      "does not fall back when the best pattern shuts it out",
      { "./*": "./src/*.ts", "./internal/*": null },
      "./internal/key",
      []
    )
    testTargets(
      "reads $ in a path as written",
      { "./*": "./src/*.ts" },
      "./$&-$'",
      ["./src/$&-$'.ts"]
    )
    testTargets(
      "lets * stand for a path that starts with /",
      { "./a*": "./src/*.ts" },
      "./a/b",
      ["./src//b.ts"]
    )
    testTargets(
      "takes the * of an exact entry as written",
      { "./star": "./src/*.js" },
      "./star",
      ["./src/*.js"]
    )
  })

  describe("by conditions", () => {
    testTargets(
      "goes on after default, as TypeScript does when its file is missing",
      { default: "./a.js", browser: "./b.js" },
      ".",
      ["./a.js", "./b.js"]
    )
    testTargets(
      "goes on after a default deeper down",
      { node: { default: "./a.js", import: "./b.js" }, browser: "./c.js" },
      ".",
      ["./a.js", "./b.js", "./c.js"]
    )
    testTargets(
      "goes on after null, as TypeScript does",
      { default: null, import: "./a.js" },
      ".",
      ["./a.js"]
    )
    testTargets(
      "follows each, nested ones too",
      {
        ".": {
          types: "./a.d.ts",
          node: { import: "./a.mjs", require: "./a.cjs" },
          browser: "./b.js",
          default: "./c.js"
        }
      },
      ".",
      ["./a.d.ts", "./a.mjs", "./a.cjs", "./b.js", "./c.js"]
    )
    testTargets(
      "leaves out one that is null",
      { "./b": { node: null, default: "./b.js" } },
      "./b",
      ["./b.js"]
    )
    testTargets(
      "follows each entry of an array",
      { "./b": [{ import: "./b.mjs" }, "./b.js"] },
      "./b",
      ["./b.mjs", "./b.js"]
    )
  })

  describe("leaves out a target that Node refuses", () => {
    testTargets("without ./ at the start", { ".": "src/a.js" }, ".", [])
    testTargets("of another package", { ".": "other/a.js" }, ".", [])
    testTargets("outside the package", { ".": "./../other/a.js" }, ".", [])
    testTargets(
      "led outside by the subpath",
      { "./*": "./src/*.js" },
      "./../../secret",
      []
    )
    testTargets(
      "in the packages installed",
      { "./b": "./node_modules/other/a.js" },
      "./b",
      []
    )
    testTargets("with a . in it", { "./b": "././a.js" }, "./b", [])
    testTargets("that is no path at all", { ".": 5, "./b": false }, "./b", [])
  })
})

describe("importTargets", () => {
  function testTargets(name, imports, specifier, expected) {
    it(name, () => {
      expect(importTargets(imports, specifier)).toEqual(expected)
    })
  }

  testTargets("reads an entry", { "#a": "./src/a.ts" }, "#a", ["./src/a.ts"])
  testTargets("reads a pattern", { "#lib/*": "./src/*.ts" }, "#lib/a/b", [
    "./src/a/b.ts"
  ])
  testTargets(
    "keeps the name of a package",
    { "#a": "@shop/rules/tax" },
    "#a",
    ["@shop/rules/tax"]
  )
  testTargets("finds nothing for a name it lacks", { "#a": "./a.js" }, "#b", [])
  testTargets("finds nothing without imports", undefined, "#a", [])
  testTargets(
    "refuses to leave the package, as Node does",
    { "#a": ["../a.js", "/a.js", "./../a.js", "./node_modules/a.js"] },
    "#a",
    []
  )
})
