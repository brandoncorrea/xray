import { existsSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { describe, expect, it } from "vitest"

import { DEFAULTS } from "../src/config.js"
import { scan } from "../src/scan.js"
import { linkFile, setupFixture } from "./helpers/fixtures.js"
import { scanProject } from "./helpers/scanning.js"

const MAY_BE_SHORT = "so dependencies, dependents and tests may be short"
const MISSING = `xray: warning: some imports name no file that xray can find, ${MAY_BE_SHORT}: `
const OUTSIDE =
  "xray: warning: some imports name files outside the folder scanned, " +
  "which dependencies leaves out: "

describe("scan on the file a path names", () => {
  // Gives src/main.js one import, and expects these files as what it names
  function testPath(name, specifier, files, dependencies) {
    it(name, () => {
      const contents = Array.isArray(files)
        ? Object.fromEntries(files.map(file => [file, ""]))
        : files
      const { index, warnings } = scanProject({
        "src/main.js": `import '${specifier}'\n`,
        ...contents
      })
      expect(index["src/main.js"].dependencies).toEqual(dependencies)
      for (const file of dependencies.filter(file => index[file])) {
        expect(index[file].dependents).toEqual(["src/main.js"])
      }
      expect(warnings).toEqual([])
    })
  }

  for (const extension of [
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".mts",
    ".cts",
    ".json"
  ]) {
    testPath(
      `adds ${extension} to a path without an extension`,
      "./page",
      [`src/page${extension}`],
      [`src/page${extension}`]
    )
  }

  testPath(
    "lists each file an extension leads to, since the reader chooses",
    "./page",
    [
      "src/page.jsx",
      "src/page.js",
      "src/page.mjs",
      "src/page.tsx",
      "src/page.json"
    ],
    [
      "src/page.tsx",
      "src/page.js",
      "src/page.jsx",
      "src/page.mjs",
      "src/page.json"
    ]
  )
  testPath(
    "lists the source and the built file beside it for ./page.js",
    "./page.js",
    ["src/page.js", "src/page.ts"],
    ["src/page.ts", "src/page.js"]
  )
  testPath(
    "takes ./page.jsx for no page.js beside it",
    "./page.jsx",
    ["src/page.js", "src/page.jsx"],
    ["src/page.jsx"]
  )
  testPath(
    "lists a declaration for ./page.mjs, and what it declares",
    "./page.mjs",
    ["src/page.mjs", "src/page.d.mts"],
    ["src/page.d.mts", "src/page.mjs"]
  )
  for (const [source, script] of [
    [".mts", ".mjs"],
    [".cts", ".cjs"]
  ]) {
    testPath(
      `takes ./page${source} for page${script} when there is no source`,
      `./page${source}`,
      [`src/page${script}`],
      [`src/page${script}`]
    )
  }
  testPath(
    "takes ./page.ts for that file alone",
    "./page.ts",
    ["src/page.js", "src/page.ts"],
    ["src/page.ts"]
  )
  testPath(
    "lists the declaration of a file of another kind",
    "./page.css",
    ["src/page.css", "src/page.d.css.ts"],
    ["src/page.d.css.ts", "src/page.css"]
  )
  testPath(
    "adds an extension after a dot in the name",
    "./page.old",
    ["src/page.old.js"],
    ["src/page.old.js"]
  )

  testPath(
    "takes a folder for the index.ts in it",
    "./pages",
    ["src/pages/index.ts"],
    ["src/pages/index.ts"]
  )
  testPath(
    "takes a folder for the index.js in it",
    "./pages/",
    ["src/pages/index.js"],
    ["src/pages/index.js"]
  )
  testPath("takes .. for the index.js there", "..", ["index.js"], ["index.js"])
  testPath(
    "takes . for the index.js there",
    ".",
    ["src/index.js"],
    ["src/index.js"]
  )
  testPath(
    "lists each index of a folder",
    "./pages",
    ["src/pages/index.js", "src/pages/index.ts"],
    ["src/pages/index.ts", "src/pages/index.js"]
  )
  testPath(
    "lists a folder's index.js beside a .ts file, which Node passes by",
    "./pages",
    ["src/pages.ts", "src/pages/index.js", "src/pages/index.ts"],
    ["src/pages.ts", "src/pages/index.js"]
  )
  testPath(
    "takes no file in the folder for ./pages/ with an extension",
    "./pages/",
    ["src/pages/.js", "src/pages/index.js"],
    ["src/pages/index.js"]
  )
  testPath(
    "takes a path that ends in / for a folder alone",
    "./pages/",
    ["src/pages.js", "src/pages/index.js"],
    ["src/pages/index.js"]
  )
  testPath(
    "takes . for a folder alone",
    ".",
    ["src.js", "src/index.js"],
    ["src/index.js"]
  )
  testPath(
    "prefers a file to a folder of the same name",
    "./pages",
    ["src/pages.js", "src/pages/index.js"],
    ["src/pages.js"]
  )
  testPath(
    "takes a folder for the main file its package.json names",
    "../shared",
    {
      "shared/package.json": '{ "main": "lib/start" }',
      "shared/lib/start.js": "",
      "shared/index.js": ""
    },
    ["shared/lib/start.js"]
  )
  testPath(
    "takes a main folder for the index.js in it",
    "../shared",
    {
      "shared/package.json": '{ "main": "./lib" }',
      "shared/lib/index.js": ""
    },
    ["shared/lib/index.js"]
  )
  testPath(
    'takes "main": "." for the index.js there',
    "../shared",
    {
      "shared/package.json": '{ "main": "." }',
      "shared/index.js": ""
    },
    ["shared/index.js"]
  )
  testPath(
    "takes a folder for its index.js when main names nothing",
    "../shared",
    {
      "shared/package.json": '{ "main": "lib/gone.js" }',
      "shared/index.js": ""
    },
    ["shared/index.js"]
  )
  testPath(
    "takes a folder for its index.js when package.json names only types",
    "../shared",
    {
      "shared/package.json": '{ "types": "./types/index.d.ts" }',
      "shared/types/index.d.ts": "",
      "shared/index.js": ""
    },
    ["shared/types/index.d.ts", "shared/index.js"]
  )
  testPath(
    "takes it so when main names nothing and types do",
    "../shared",
    {
      "shared/package.json": '{ "main": "./gone.js", "types": "./start.d.ts" }',
      "shared/start.d.ts": "",
      "shared/index.js": ""
    },
    ["shared/start.d.ts", "shared/index.js"]
  )
  testPath(
    "passes over an empty typings and a types that is no text, as TypeScript does",
    "../shared",
    {
      "shared/package.json":
        '{ "typings": "", "types": 5, "main": "./start.js" }',
      "shared/start.ts": "",
      "shared/index.ts": ""
    },
    ["shared/start.ts"]
  )
  testPath(
    'takes "main": "" for none',
    "../shared/",
    {
      "shared/package.json": '{ "main": "" }',
      "shared/index.js": "",
      "shared.js": ""
    },
    ["shared/index.js"]
  )
  testPath(
    'takes "main": "./lib/" for the folder, and for the file lib.js as Node does',
    "../shared",
    {
      "shared/package.json": '{ "main": "./lib/" }',
      "shared/lib/index.ts": "",
      "shared/lib.js": ""
    },
    ["shared/lib/index.ts", "shared/lib.js"]
  )
  testPath(
    'takes "module": "./lib/" for the file lib.ts as bundlers do',
    "../shared",
    {
      "shared/package.json": '{ "module": "./lib/" }',
      "shared/lib.ts": ""
    },
    ["shared/lib.ts"]
  )
  testPath(
    'takes "module": "./lib.js" for its source as bundlers do',
    "../shared",
    {
      "shared/package.json": '{ "module": "./lib.js" }',
      "shared/lib.ts": ""
    },
    ["shared/lib.ts"]
  )
  it("takes a folder for its index.js when package.json is broken, and warns", () => {
    const { index, warnings } = scanProject({
      "main.js": "import './shared'\n",
      "shared/package.json": "{",
      "shared/index.js": ""
    })
    expect(index["main.js"].dependencies).toEqual(["shared/index.js"])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain(
      "failed to read <project>/shared/package.json: "
    )
  })

  testPath(
    "reads past the query a bundler takes",
    "./worker.js?worker&inline",
    ["src/worker.js"],
    ["src/worker.js"]
  )
  testPath(
    "reads past a fragment",
    "./icons.svg#menu",
    ["src/icons.svg"],
    ["src/icons.svg"]
  )
  testPath(
    "lists a file with a # in its name, which require() reads, as well",
    "./a.js#b",
    ["src/a.js#b", "src/a.js"],
    ["src/a.js#b", "src/a.js"]
  )
  testPath(
    "reads %20 as a space, as import does",
    "./a%20b.js",
    ["src/a b.js"],
    ["src/a b.js"]
  )
  testPath(
    "takes a lone % as it is",
    "./100%.js",
    ["src/100%.js"],
    ["src/100%.js"]
  )

  it("lists the importers of files named as members of every object", () => {
    const { index } = scanProject({
      "main.js":
        "import './constructor'\nimport './toString'\nimport './__proto__'\n",
      "constructor.js": "",
      "toString.js": "",
      "__proto__.js": ""
    })
    for (const name of ["constructor", "toString", "__proto__"]) {
      expect(index[`${name}.js`]).toMatchObject({
        dependents: ["main.js"],
        lines: 0
      })
    }
    expect(index["main.js"].dependencies).toEqual([
      "constructor.js",
      "toString.js",
      "__proto__.js"
    ])
  })

  it("lists dependents in alphabetical order", () => {
    const importers = ["b/z.js", "b.js", "a.js", "c.js", "a/y.js"]
    const { index } = scanProject({
      ...Object.fromEntries(
        importers.map(file => [
          file,
          `import '${file.includes("/") ? ".." : "."}/used.js'\n`
        ])
      ),
      "used.js": ""
    })
    expect(index["used.js"].dependents).toEqual([
      "a.js",
      "a/y.js",
      "b.js",
      "b/z.js",
      "c.js"
    ])
  })

  it("takes a path through a link for the file it leads to, as Node does", () => {
    const root = setupFixture({
      "src/main.js": "import './link/rake.js'\n",
      "lib/rake.js": ""
    })
    try {
      symlinkSync(join(root, "lib"), join(root, "src/link"), "junction")
      const index = scan(root, {}, DEFAULTS)
      expect(index["src/main.js"].dependencies).toEqual(["lib/rake.js"])
      expect(index["lib/rake.js"].dependents).toEqual(["src/main.js"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("finds a file it does not scan, by a link outside a folder that is a link", () => {
    const root = setupFixture({
      "shop/src/main.js": "import '../../seeds/list.json'\n",
      "shop/data/list.json": "{}"
    })
    try {
      symlinkSync(join(root, "shop"), join(root, "link"), "junction")
      symlinkSync(join(root, "shop/data"), join(root, "seeds"), "junction")
      const index = scan(join(root, "link"), {}, DEFAULTS)
      expect(index["src/main.js"].dependencies).toEqual(["data/list.json"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("lists a link to a file, and the file it leads to", () => {
    const root = setupFixture({
      "src/main.js": "import './link.js'\n",
      "lib/rake.js": ""
    })
    try {
      const canFollow = linkFile(
        join(root, "lib/rake.js"),
        join(root, "src/link.js")
      )
      const index = scan(root, {}, DEFAULTS)
      expect(index["src/main.js"].dependencies).toEqual([
        "src/link.js",
        ...(canFollow ? ["lib/rake.js"] : [])
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("takes a path in another case exactly where the disk does", () => {
    const root = setupFixture({
      "src/main.js": "import './Rake.js'\n",
      "src/rake.js": ""
    })
    try {
      const isSame = existsSync(join(root, "src/Rake.js"))
      expect(scan(root, {}, DEFAULTS)["src/rake.js"].dependents).toEqual(
        isSame ? ["src/main.js"] : []
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("takes a file: URL", () => {
    const root = setupFixture({ "src/rake.js": "" })
    try {
      const url = pathToFileURL(join(root, "src/rake.js"))
      writeFileSync(
        join(root, "main.js"),
        `import '${url}'\nimport 'file://elsewhere:x'\n`
      )
      const index = scan(root, {}, DEFAULTS)
      expect(index["main.js"].dependencies).toEqual(["src/rake.js"])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  describe("that is not there", () => {
    it("keeps it as written, and warns", () => {
      const { index, warnings } = scanProject({
        "src/main.js":
          "import './gone.js'\nimport '../made/page'\nimport './empty'\n",
        "src/other.js": "import './gone.js'\n",
        "src/empty/notes.txt": ""
      })
      expect(index["src/main.js"].dependencies).toEqual([
        "src/gone.js",
        "made/page",
        "src/empty"
      ])
      expect(warnings).toEqual([
        `${MISSING}./gone.js in src/main.js, ../made/page in src/main.js, ` +
          "./empty in src/main.js, ./gone.js in src/other.js\n"
      ])
    })

    it("lists the folder scanned, when that has no index, as .", () => {
      const { index, warnings } = scanProject({
        "main.js": "import '.'\n",
        "src/main.js": "import '..'\n"
      })
      expect(index["main.js"].dependencies).toEqual(["."])
      expect(index["src/main.js"].dependencies).toEqual(["."])
      expect(warnings).toEqual([`${MISSING}. in main.js, .. in src/main.js\n`])
    })

    it("says so wherever the path leads", () => {
      const { index, warnings } = scanProject({
        "src/main.js": "import '/src/page.js'\nimport '../../gone.js'\n",
        "src/page.js": ""
      })
      expect(index["src/main.js"].dependencies).toEqual([])
      expect(warnings).toEqual([
        `${MISSING}/src/page.js in src/main.js, ../../gone.js in src/main.js\n`
      ])
    })
  })

  it("leaves out a file outside the folder scanned, and warns", () => {
    const { index, warnings } = scanProject(
      {
        "app/main.js":
          "import '../shared/env.js'\nimport '..'\nimport './..hidden/a.js'\n",
        "app/..hidden/a.js": "",
        "shared/env.js": "",
        "index.js": ""
      },
      { folder: "app" }
    )
    expect(index["main.js"].dependencies).toEqual(["..hidden/a.js"])
    expect(warnings[0]).toBe(
      `${OUTSIDE}../shared/env.js in main.js, .. in main.js\n`
    )
  })

  it("leaves out one that \\ leads to, on any system", () => {
    const { index, warnings } = scanProject(
      {
        "app/src/main.js":
          "import './..\\\\..\\\\shared\\\\env.js'\nimport './..\\\\..\\\\gone.js'\n",
        "shared/env.js": ""
      },
      { folder: "app" }
    )
    expect(index["src/main.js"].dependencies).toEqual([])
    expect(warnings.slice(0, 2)).toEqual([
      `${MISSING}./..\\..\\gone.js in src/main.js\n`,
      `${OUTSIDE}./..\\..\\shared\\env.js in src/main.js\n`
    ])
  })
})
