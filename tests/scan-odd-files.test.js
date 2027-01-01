import { describe, expect, it, vi } from "vitest"

import { DEFAULTS } from "../src/config.js"
import { createFolderFinder } from "../src/folderPatterns.js"
import { createImportLocator } from "../src/locateImport.js"
import { scan } from "../src/scan.js"
import { scanProject } from "./helpers/scanning.js"

vi.mock("../src/folderPatterns.js", { spy: true })
vi.mock("../src/locateImport.js", { spy: true })
vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal()
  const readdirSync = (path, options) => {
    if (/locked.?$/.test(path)) throw new Error("EACCES: permission denied")
    return fs.readdirSync(path, options)
  }
  return { ...fs, readdirSync }
})

describe("scan beside an odd file", () => {
  const goodFiles = {
    "src/main.ts": "import 'node:fs'\nimport './rake'\n",
    "src/rake.ts": ""
  }

  function testConfig(name, config, reason) {
    it(name, () => {
      const { index, warnings } = scanProject({
        ...goodFiles,
        "tsconfig.json": JSON.stringify(config)
      })
      expect(index["src/rake.ts"].dependents).toEqual(["src/main.ts"])
      expect(warnings).toEqual(
        reason ? [`xray: warning: <project>/tsconfig.json: ${reason}\n`] : []
      )
    })
  }

  const noPath = name =>
    `what it has as ${name} is no path. xray leaves that out.`
  for (const references of [
    {},
    [{}],
    [{ path: "./src" }, null],
    ["./src"],
    "src",
    [{ path: 5 }]
  ]) {
    testConfig(
      `takes the references ${JSON.stringify(references)} for a mistake`,
      { references },
      noPath("references")
    )
  }
  testConfig(
    "takes references: false for a mistake",
    { references: false },
    noPath("references")
  )
  testConfig(
    "takes outDir: false for a mistake",
    { compilerOptions: { outDir: false } },
    noPath("outDir")
  )
  testConfig("takes references: null for none", { references: null })
  testConfig("takes outDir: null for none", {
    compilerOptions: { outDir: null }
  })

  for (const text of ['{ "extends": "gone" }', '{ "extends": "gone", ']) {
    it(`reads the rest beside a tsconfig.json with ${text}`, () => {
      const { index, warnings } = scanProject({
        ...goodFiles,
        "tsconfig.json": text
      })
      expect(index["src/rake.ts"].dependents).toEqual(["src/main.ts"])
      expect(warnings).toEqual([
        expect.stringMatching(
          /^xray: warning: <project>\/tsconfig\.json: .* xray reads only the options in tsconfig\.json itself\.\n$/
        )
      ])
    })
  }

  it("leaves out an outDir and a rootDir that are no paths, and reads the rest", () => {
    const { index, warnings } = scanProject({
      "package.json": '{ "workspaces": ["tools"] }',
      "main.ts": "import 'tools'\nimport '@/hoe'\n",
      "tools/package.json": '{ "name": "tools", "main": "./typed/rake.js" }',
      "tools/tsconfig.json": JSON.stringify({
        compilerOptions: { outDir: 5, rootDir: true, declarationDir: "typed" }
      }),
      "tools/src/rake.ts": "",
      "tsconfig.json": JSON.stringify({
        references: [null],
        compilerOptions: { paths: { "@/*": ["./tools/src/*"] } }
      }),
      "tools/src/hoe.ts": ""
    })
    expect(index["main.ts"].dependencies).toEqual([
      "tools/src/rake.ts",
      "tools/src/hoe.ts"
    ])
    expect(warnings).toEqual(
      expect.arrayContaining([
        `xray: warning: <project>/tsconfig.json: ${noPath("references")}\n`,
        `xray: warning: <project>/tools/tsconfig.json: ${noPath("rootDir, outDir")}\n`
      ])
    )
  })

  it("passes over a folder it cannot read", () => {
    const { index, warnings } = scanProject({ ...goodFiles, "locked/a.ts": "" })
    expect(Object.keys(index)).toEqual(["src/main.ts", "src/rake.ts"])
    expect(warnings).toEqual([
      "xray: warning: failed to read <project>/locked/, " +
        "so files are missing from the index: EACCES: permission denied\n"
    ])
  })

  it("passes over it as well when a workspace looks there", () => {
    const { index } = scanProject({
      "package.json": '{ "workspaces": ["locked/*", "tools/*"] }',
      "main.ts": "import 'hoe'\n",
      "locked/rake/package.json": '{ "name": "rake" }',
      "tools/hoe/package.json": '{ "name": "hoe", "main": "./hoe.ts" }',
      "tools/hoe/hoe.ts": ""
    })
    expect(index["main.ts"].dependencies).toEqual(["tools/hoe/hoe.ts"])
  })

  it("finds a package of the workspace there by its whole path", () => {
    const { index } = scanProject({
      "package.json": '{ "workspaces": ["locked/rake", "locked/hoe"] }',
      "main.ts": "import 'rake'\n",
      "locked/rake/package.json": '{ "name": "rake", "main": "./src/rake.js" }',
      "locked/rake/src/rake.js": ""
    })
    expect(index["main.ts"].dependencies).toEqual(["locked/rake/src/rake.js"])
  })

  it("finds a package in a folder whose files it cannot list", () => {
    const { index } = scanProject({
      "package.json": '{ "dependencies": { "hoe": "file:locked" } }',
      "main.ts": "import 'hoe'\n",
      "locked/package.json": '{ "main": "./dist/hoe.js" }',
      "locked/src/hoe.ts": ""
    })
    expect(index["main.ts"].dependencies).toEqual(["locked/src/hoe.ts"])
  })

  it("fails when there is no folder to scan", () => {
    expect(() => scan("/no-such-folder", {}, DEFAULTS)).toThrow("ENOENT")
  })

  it("lists the file without its imports when a bug in xray stops it there", () => {
    createImportLocator.mockReturnValueOnce(specifier => {
      if (specifier === "./odd") throw new TypeError("no such thing")
      return { files: [] }
    })
    const { index, warnings } = scanProject({
      ...goodFiles,
      "src/hoe.ts": "import './odd'\nexport const hoe = 1\n"
    })
    expect(Object.keys(index)).toHaveLength(3)
    expect(index["src/hoe.ts"]).toMatchObject({
      exports: ["hoe"],
      dependencies: []
    })
    expect(warnings).toEqual([
      "xray: warning: cannot follow the imports of src/hoe.ts, so dependencies, " +
        "dependents and tests may be short: no such thing\n"
    ])
  })

  it("does not take a bug in the search for a workspace for too long a search", () => {
    createFolderFinder.mockReturnValueOnce(() => {
      throw new TypeError("no such thing")
    })
    const { warnings } = scanProject({
      "package.json": '{ "workspaces": ["*"] }',
      "main.ts": "import 'rake'\n"
    })
    expect(warnings).toEqual([
      "xray: warning: cannot follow the imports of main.ts, so dependencies, " +
        "dependents and tests may be short: no such thing\n"
    ])
  })
})
