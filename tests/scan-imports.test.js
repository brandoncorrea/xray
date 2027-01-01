import { describe, expect, it } from "vitest"

import { scanProject } from "./helpers/scanning.js"

const COMPUTED =
  "xray: warning: imports with a computed path cannot be followed, " +
  "so dependencies, dependents and tests may be short: "

describe("scan on .mjs and .cjs files", () => {
  it("reads them by default, and what they import", () => {
    const { index, warnings } = scanProject({
      "scripts/build.mjs":
        "import { stars } from '../src/stars.js'\nexport const count = stars\n",
      "scripts/clean.cjs":
        "'use strict'\nconst { rm } = require('./rm.cjs')\nrm()\n",
      "scripts/rm.cjs": "exports.rm = () => {}\n",
      "src/stars.js": "export const stars = 9\n"
    })
    expect(Object.keys(index).sort()).toEqual([
      "scripts/build.mjs",
      "scripts/clean.cjs",
      "scripts/rm.cjs",
      "src/stars.js"
    ])
    expect(index["scripts/build.mjs"].exports).toEqual(["count"])
    expect(index["src/stars.js"].dependents).toEqual(["scripts/build.mjs"])
    expect(index["scripts/rm.cjs"].dependents).toEqual(["scripts/clean.cjs"])
    expect(warnings).toEqual([])
  })

  it("reads a .cjs file as CommonJS, which need not parse as a module", () => {
    const { index, warnings } = scanProject({
      "config.cjs": [
        "if (process.env.CI) return",
        "with (require('./settings.cjs')) apply()",
        ""
      ].join("\n"),
      "settings.cjs": "module.exports = {}\n"
    })
    expect(index["settings.cjs"].dependents).toEqual(["config.cjs"])
    expect(warnings).toEqual([])
  })
})

describe("scan on modules loaded by a call", () => {
  function testLoad(name, file, source, dependencies = ["src/page.js"]) {
    it(name, () => {
      const { index, warnings } = scanProject({
        [file]: source,
        "src/page.js": "export const page = 1\n"
      })
      expect(index[file].dependencies).toEqual(dependencies)
      expect(index["src/page.js"].dependents).toEqual(
        dependencies.length ? [file] : []
      )
      expect(warnings).toEqual([])
    })
  }

  testLoad(
    "follows import() of a fixed string",
    "src/main.js",
    "export const open = async () => { await import('./page.js') }\n"
  )
  testLoad(
    "follows import() in TypeScript",
    "src/main.ts",
    "export const open = (): Promise<unknown> => import('./page.js')\n"
  )
  testLoad(
    "follows import() of a template with nothing to fill in",
    "src/main.js",
    "export const open = () => import(`./page.js`)\n"
  )
  testLoad(
    "follows import() with options",
    "src/main.js",
    "export const open = () => import('./page.js', { with: { type: 'text' } })\n"
  )
  testLoad(
    "follows require() inside a function",
    "src/main.js",
    "export function open() { return require('./page.js') }\n"
  )
  testLoad(
    "follows a type written as import()",
    "src/main.ts",
    "export type Page = import('./page.js').Page\n"
  )
  testLoad(
    "follows typeof import()",
    "src/main.ts",
    "export type Page = typeof import('./page.js')\n"
  )
  testLoad(
    "follows an import inside a declared module",
    "src/main.d.ts",
    "declare module 'pages' {\n  import { page } from './page.js'\n  export { page }\n}\n"
  )
  testLoad(
    "takes no other call for require()",
    "src/main.js",
    "export const open = load => [load('./page.js'), load.require('./page.js')]\n",
    []
  )
  testLoad(
    "takes require() of nothing for no import",
    "src/main.js",
    "export const open = () => require()\n",
    []
  )

  for (const call of [
    "require.resolve",
    "import.meta.resolve",
    "vi.mock",
    "vi.doMock",
    "vi.unmock",
    "vi.doUnmock",
    "vi.importActual",
    "vi.importMock",
    "jest.mock",
    "jest.doMock",
    "jest.setMock",
    "jest.unmock",
    "jest.dontMock",
    "jest.requireActual",
    "jest.requireMock",
    "jest.createMockFromModule",
    "mock.module",
    "t.mock.module"
  ]) {
    testLoad(
      `follows ${call}()`,
      "src/main.js",
      `${call}('./page.js', () => ({}))\n`
    )
  }
  testLoad(
    "follows vi.mock() of an import(), once",
    "src/main.ts",
    "vi.mock(import('./page.js'), () => ({}))\n"
  )
  testLoad(
    "takes no other method for a mock",
    "src/main.js",
    "vi.stub('./page.js'); page.mock('./page.js'); mock.fn('./page.js'); page.module('./page.js')\n",
    []
  )
  testLoad(
    "takes no computed member for one of the mocks",
    "src/main.js",
    "vi[mock]('./page.js'); vi.mock.each('./page.js')\n",
    []
  )
  testLoad(
    "follows module.require()",
    "src/main.cjs",
    "module.require('./page.js')\n"
  )
  testLoad(
    "follows jest.unstable_mockModule()",
    "src/main.js",
    "jest.unstable_mockModule('./page.js', () => ({}))\n"
  )
  for (const create of ["createRequire", "module.createRequire"]) {
    testLoad(
      `follows a call of what ${create}() gives`,
      "src/main.js",
      `${create}(import.meta.url)('./page.js')\n`
    )
  }
  testLoad(
    "takes no other call of a call for a load",
    "src/main.js",
    "create(import.meta.url)('./page.js'); (() => {})()('./page.js')\n",
    []
  )
  testLoad(
    "takes no require() of what a call gives",
    "src/main.js",
    "create().require('./page.js')\n",
    []
  )
  testLoad(
    "takes no resolve() of another object",
    "src/main.js",
    "path.resolve('./page.js'); import.meta.other.resolve('./page.js'); resolve('./page.js')\n",
    []
  )

  describe("by a URL", () => {
    testLoad(
      "follows new URL() of a script beside the module",
      "src/main.js",
      "export const page = new Worker(new URL('./page.js', import.meta.url))\n"
    )
    testLoad(
      "takes no other URL for a script",
      "src/main.js",
      [
        "new URL('./page.js', 'https://example.com')",
        "new URL('./page.js')",
        "new URL(name, import.meta.url)",
        "new Page('./page.js', import.meta.url)",
        "new URL('./page', import.meta.url)",
        "new URL('./page.js', import.meta.dirname)",
        "new URL()"
      ].join("\n"),
      []
    )

    it("takes no folder, data file or file still to be written for a script", () => {
      const { index, warnings } = scanProject({
        "src/main.js": ["..", "./", "./stars.txt", "./made.js"]
          .map(path => `new URL('${path}', import.meta.url)\n`)
          .join(""),
        "src/stars.txt": "",
        "src/index.js": "",
        "index.js": ""
      })
      expect(index["src/main.js"].dependencies).toEqual([])
      expect(warnings).toEqual([])
    })
  })

  it("lists dependencies in the order the file names them, with new URL() last", () => {
    const { index } = scanProject({
      "src/main.js": [
        "new URL('./e.js', import.meta.url)",
        "import './b.js'",
        "const load = () => [import('./d.js'), require('./a.js')]",
        "import './c.js'"
      ].join("\n"),
      "src/a.js": "",
      "src/b.js": "",
      "src/c.js": "",
      "src/d.js": "",
      "src/e.js": ""
    })
    expect(index["src/main.js"].dependencies).toEqual([
      "src/b.js",
      "src/d.js",
      "src/a.js",
      "src/c.js",
      "src/e.js"
    ])
  })

  it("reads an expression too deep to walk by recursion", () => {
    const sum = Array(4000).fill("1").join(" + ")
    const { index } = scanProject({
      "src/main.js": `export const load = () => import('./page.js')\nexport const n = ${sum}\n`,
      "src/page.js": ""
    })
    expect(index["src/main.js"].dependencies).toEqual(["src/page.js"])
  })

  it("reads a chain of members too long to walk by recursion", () => {
    const { index } = scanProject({
      "src/main.js": `import './page.js'\nx${".a".repeat(30_000)}()\n`,
      "src/page.js": ""
    })
    expect(index["src/main.js"].dependencies).toEqual(["src/page.js"])
  })

  it("reads an array too long to pass as arguments", () => {
    const { index } = scanProject({
      "src/main.js": `import './page.js'\nexport const n = [${"1,".repeat(200000)}]\n`,
      "src/page.js": ""
    })
    expect(index["src/main.js"].dependencies).toEqual(["src/page.js"])
  })

  describe("by a computed path", () => {
    it("says where, in one warning", () => {
      const { index, warnings } = scanProject({
        "src/main.js": [
          'const name = "page"',
          "export const open = () => import(`./${name}.js`)",
          "",
          "export const read = () => require(name)",
          "vi.mock(name)",
          "require.resolve(name)"
        ].join("\n"),
        "src/all.js": "export const pages = import.meta.glob('./*.js')\n",
        "src/old.js": "module.exports = require.context('./pages')\n",
        "src/page.js": ""
      })
      expect(index["src/main.js"].dependencies).toEqual([])
      expect(warnings).toEqual([
        `${COMPUTED}src/all.js:1, src/main.js:2, src/main.js:4, src/main.js:5, src/main.js:6, src/old.js:1\n`
      ])
    })

    it("takes a computed URL for an import only when it ends as a script does", () => {
      const { warnings } = scanProject({
        "src/main.js": [
          "new URL(`./${name}.js`, import.meta.url)",
          "new URL('./' + name + '.ts', import.meta.url)",
          "new URL(`./${name}.json`, import.meta.url)",
          "new URL('./data/' + name, import.meta.url)",
          "new URL(5, import.meta.url)"
        ].join("\n")
      })
      expect(warnings).toEqual([`${COMPUTED}src/main.js:1, src/main.js:2\n`])
    })

    it("counts from the first line, though it is empty, in the order of the source", () => {
      const { warnings } = scanProject({
        "a.js": [
          "",
          "new URL(`./${name}.js`, import.meta.url)",
          "import(name)",
          "new URL(`./${name}.js`, import.meta.url)"
        ].join("\n")
      })
      expect(warnings).toEqual([`${COMPUTED}a.js:2, a.js:3, a.js:4\n`])
    })

    it("counts the lines of many without counting any twice", () => {
      const count = 60_000
      const { warnings } = scanProject({ "a.js": "require(x)\n".repeat(count) })
      expect(warnings).toEqual([
        expect.stringContaining(`and ${count - 20} more\n`)
      ])
    })

    it("takes no other glob or context for a load", () => {
      const { warnings } = scanProject({
        "src/main.js":
          "export const found = [files.glob('*'), canvas.context('2d'), import.meta.dirname]\n"
      })
      expect(warnings).toEqual([])
    })

    it("names twenty places and counts the rest", () => {
      const loads = count => "import(name)\n".repeat(count)
      const twenty = scanProject({ "a.js": loads(20) }).warnings[0]
      const more = scanProject({ "a.js": loads(21) }).warnings[0]
      expect(twenty).toMatch(/a\.js:19, a\.js:20\n$/)
      expect(more).toMatch(/a\.js:19, a\.js:20 and 1 more\n$/)
    })

    it("names places in hidden folders last", () => {
      const { warnings } = scanProject({
        ".copy/a.js": "import(name)\n",
        "src/.copy/a.js": "import(name)\n",
        "src/b.js": "import(name)\n"
      })
      expect(warnings).toEqual([
        `${COMPUTED}src/b.js:1, .copy/a.js:1, src/.copy/a.js:1\n`
      ])
    })

    it("says nothing when only the paths of the files are wanted", () => {
      const { warnings } = scanProject(
        { "src/main.js": "import(name)\n" },
        { options: { filesOnly: true } }
      )
      expect(warnings).toEqual([])
    })
  })
})

describe("scan on files as Windows programs write them", () => {
  const written = code => `\uFEFF${code.replaceAll("\n", "\r\n")}`

  const codeFor = kind =>
    kind === "cjs"
      ? "require('./rake.js')\n//\n"
      : "export * from './rake.js'\n// all\n"

  for (const kind of ["js", "jsx", "cjs", "ts", "tsx", "d.ts"]) {
    it(`reads .${kind} with a byte order mark and Windows line ends`, () => {
      const { index, warnings } = scanProject({
        [`main.${kind}`]: written(codeFor(kind)),
        "rake.js": ""
      })
      expect(index[`main.${kind}`]).toMatchObject({
        dependencies: ["rake.js"],
        lines: 2
      })
      expect(warnings).toEqual([])
    })
  }

  it("reads .astro so", () => {
    const { index } = scanProject({
      "Page.astro": written("---\nimport './rake.js'\n---\n<p />\n"),
      "rake.js": ""
    })
    expect(index["Page.astro"]).toMatchObject({
      dependencies: ["rake.js"],
      lines: 4
    })
  })
})
