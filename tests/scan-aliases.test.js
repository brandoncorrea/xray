import { describe, expect, it } from "vitest"

import { scanProject } from "./helpers/scanning.js"

const UNKNOWN =
  /^xray: warning: some imports name no package or alias that xray can find/

function tsconfig(compilerOptions, others = {}) {
  return JSON.stringify({ ...others, compilerOptions })
}

// Gives src/main.ts one import, and expects these files as what it names
function testImport(name, specifier, files, dependencies) {
  it(name, () => {
    const { index, warnings } = scanProject({
      "src/main.ts": `import '${specifier}'\n`,
      ...files
    })
    expect(index["src/main.ts"].dependencies).toEqual(dependencies)
    for (const file of dependencies.filter(file => index[file])) {
      expect(index[file].dependents).toEqual(["src/main.ts"])
    }
    expect(warnings).toEqual([])
  })
}

describe("scan on the aliases of a tsconfig.json", () => {
  const PATHS = tsconfig({
    paths: { "@/*": ["./src/*"], shop: ["./src/shop.ts"] }
  })

  testImport(
    "follows a pattern",
    "@/lib/price",
    {
      "tsconfig.json": PATHS,
      "src/lib/price.ts": ""
    },
    ["src/lib/price.ts"]
  )
  testImport(
    "follows an exact name",
    "shop",
    {
      "tsconfig.json": PATHS,
      "src/shop.ts": ""
    },
    ["src/shop.ts"]
  )
  testImport(
    "takes a folder for the index.ts in it",
    "@/lib",
    {
      "tsconfig.json": PATHS,
      "src/lib/index.ts": ""
    },
    ["src/lib/index.ts"]
  )
  testImport(
    "takes the first path that names a file",
    "@/a",
    {
      "tsconfig.json": tsconfig({
        paths: { "@/*": ["./none/*", "./b/*", "./src/*"] }
      }),
      "b/a.ts": "",
      "src/a.ts": ""
    },
    ["b/a.ts"]
  )
  testImport(
    "prefers the pattern with the longest part before the *",
    "@/ui/box",
    {
      "tsconfig.json": tsconfig({
        paths: { "@/*": ["./src/*"], "@/ui/*": ["./kit/*"] }
      }),
      "src/ui/box.ts": "",
      "kit/box.ts": ""
    },
    ["kit/box.ts"]
  )
  testImport(
    "prefers an alias to a package of the same name",
    "shop",
    {
      "package.json": '{ "workspaces": ["packages/*"] }',
      "packages/shop/package.json": '{ "name": "shop" }',
      "packages/shop/index.ts": "",
      "tsconfig.json": PATHS,
      "src/shop.ts": ""
    },
    ["src/shop.ts"]
  )
  testImport(
    "lists the package's index.js as well, since Node knows no alias",
    "shop",
    {
      "package.json": '{ "workspaces": ["packages/*"] }',
      "packages/shop/package.json": '{ "name": "shop" }',
      "packages/shop/index.js": "",
      "tsconfig.json": PATHS,
      "src/shop.ts": ""
    },
    ["src/shop.ts", "packages/shop/index.js"]
  )
  testImport(
    "takes a main file ./lib/ for lib.js, as Node does",
    "shop",
    {
      "package.json": '{ "workspaces": ["packages/*"] }',
      "packages/shop/package.json": '{ "name": "shop", "main": "./lib/" }',
      "packages/shop/lib.js": "",
      "tsconfig.json": PATHS,
      "src/shop.ts": ""
    },
    ["src/shop.ts", "packages/shop/lib.js"]
  )
  testImport(
    "needs no source of a built file when an alias leads to it",
    "shop",
    {
      "package.json": '{ "workspaces": ["packages/*"] }',
      "packages/shop/package.json":
        '{ "name": "shop", "main": "./dist/shop.js" }',
      "packages/shop/start.ts": "",
      "tsconfig.json": tsconfig({
        paths: { shop: ["./packages/shop/start.ts"] }
      })
    },
    ["packages/shop/start.ts"]
  )
  testImport(
    "goes on to the packages when an alias names no file",
    "shop",
    {
      "package.json": '{ "workspaces": ["packages/*"] }',
      "packages/shop/package.json": '{ "name": "shop" }',
      "packages/shop/index.ts": "",
      "tsconfig.json": PATHS
    },
    ["packages/shop/index.ts"]
  )

  testImport(
    "follows baseUrl",
    "lib/price",
    {
      "tsconfig.json": tsconfig({ baseUrl: "./src" }),
      "src/lib/price.ts": ""
    },
    ["src/lib/price.ts"]
  )
  testImport(
    "reads what the config extends",
    "@/a",
    {
      "tsconfig.json": '{ "extends": "./config/base.json" }',
      "config/base.json": tsconfig({ paths: { "@/*": ["../src/*"] } }),
      "src/a.ts": ""
    },
    ["src/a.ts"]
  )
  testImport(
    "reads comments and trailing commas",
    "@/a",
    {
      "tsconfig.json":
        '// ours\n{ "compilerOptions": { "paths": { "@/*": ["./src/*"], }, }, }',
      "src/a.ts": ""
    },
    ["src/a.ts"]
  )
  testImport(
    "reads the configs beside it that it refers to",
    "@/a",
    {
      "tsconfig.json": JSON.stringify({
        files: [],
        references: [{ path: "./tsconfig.app.json" }, { path: "./none.json" }]
      }),
      "tsconfig.app.json": tsconfig({ paths: { "@/*": ["./src/*"] } }),
      "src/a.ts": ""
    },
    ["src/a.ts"]
  )
  testImport(
    "leaves the aliases of another project it refers to alone",
    "react",
    {
      "package.json": '{ "dependencies": { "react": "^19" } }',
      "tsconfig.json":
        '{ "references": [{ "path": "./other/tsconfig.json" }] }',
      "other/tsconfig.json": tsconfig({ paths: { react: ["./react.ts"] } }),
      "other/react.ts": ""
    },
    []
  )
  testImport(
    "reads a jsconfig.json",
    "@/a",
    {
      "jsconfig.json": PATHS,
      "src/a.js": ""
    },
    ["src/a.js"]
  )
  testImport(
    "prefers the tsconfig.json beside a jsconfig.json",
    "@/a",
    {
      "tsconfig.json": PATHS,
      "jsconfig.json": tsconfig({ paths: { "@/*": ["./old/*"] } }),
      "src/a.ts": "",
      "old/a.ts": ""
    },
    ["src/a.ts"]
  )
  testImport(
    "reads the nearest config alone, as TypeScript does",
    "@/a",
    {
      "src/tsconfig.json": tsconfig({ paths: { "@/*": ["./*"] } }),
      "src/a.ts": "",
      "tsconfig.json": tsconfig({ paths: { "@/*": ["./other/*"] } }),
      "other/a.ts": ""
    },
    ["src/a.ts"]
  )
  testImport(
    "says nothing of an alias for an installed file",
    "react",
    {
      "tsconfig.json": tsconfig({
        paths: { react: ["./node_modules/@types/react"] }
      }),
      "node_modules/@types/react/index.d.ts": ""
    },
    []
  )

  it("warns about a name that is no alias and no package", () => {
    const { index, warnings } = scanProject({
      "tsconfig.json": PATHS,
      "src/main.ts": "import '@/gone'\n"
    })
    expect(index["src/main.ts"].dependencies).toEqual([])
    expect(warnings).toEqual([expect.stringMatching(UNKNOWN)])
  })

  it("reads the aliases of a config that extends a package not installed, and warns once", () => {
    const { index, warnings } = scanProject({
      "package.json": '{ "dependencies": { "framework": "^7" } }',
      "tsconfig.json":
        '{ "extends": "framework/strict", // theirs\n' +
        '"compilerOptions": { "paths": { "@/*": ["./src/*"], }, }, }',
      "src/a.ts": "",
      "src/b.ts": "import '@/a'\n",
      "src/deep/c.ts": "import '@/a'\n"
    })
    expect(index["src/a.ts"].dependents).toEqual(["src/b.ts", "src/deep/c.ts"])
    expect(warnings).toEqual([
      "xray: warning: <project>/tsconfig.json: File 'framework/strict' not found. " +
        "xray reads only the options in tsconfig.json itself.\n"
    ])
  })

  it("warns about aliases that TypeScript refuses, and follows none", () => {
    const { index, warnings } = scanProject({
      "package.json": "{}",
      "tsconfig.json": tsconfig({ paths: { "@/*": ["src/*"] } }),
      "src/main.ts": "import '@/a'\n",
      "src/a.ts": ""
    })
    expect(index["src/main.ts"].dependencies).toEqual([])
    expect(warnings).toEqual([
      expect.stringMatching(
        /^xray: warning: <project>\/tsconfig\.json: Non-relative paths/
      ),
      expect.stringMatching(UNKNOWN)
    ])
  })

  it("warns about a config that is not one, and goes on", () => {
    const { warnings } = scanProject({
      "tsconfig.json": '{ "extends": 1 }',
      "src/main.ts": "import './a'\n",
      "src/a.ts": "import 'a-b'\n"
    })
    expect(warnings[0]).toMatch(/^xray: warning: <project>\/tsconfig\.json: /)
  })
})

describe("scan on the # names of a package.json's imports", () => {
  const pkg = imports => JSON.stringify({ name: "shop", imports })

  testImport(
    "follows a name",
    "#price",
    {
      "package.json": pkg({ "#price": "./src/price.ts" }),
      "src/price.ts": ""
    },
    ["src/price.ts"]
  )
  testImport(
    "follows a pattern, under every condition",
    "#lib/price",
    {
      "package.json": pkg({
        "#lib/*": { browser: "./web/*.ts", default: "./src/*.ts" }
      }),
      "web/price.ts": "",
      "src/price.ts": ""
    },
    ["web/price.ts", "src/price.ts"]
  )
  for (const [name, compilerOptions] of Object.entries({
    baseUrl: { baseUrl: "." },
    "an alias for every name": { paths: { "*": ["./src/*"] } }
  })) {
    testImport(
      `follows a name with ${name}`,
      "#lib/price",
      {
        "package.json": JSON.stringify({
          main: "./index.ts",
          imports: { "#lib/*": "./lib/*.ts" }
        }),
        "tsconfig.json": tsconfig(compilerOptions),
        "index.ts": "",
        "src/index.ts": "",
        "lib/price.ts": ""
      },
      ["lib/price.ts"]
    )
  }
  testImport(
    "follows a name with a query",
    "#lib/price.svg?raw",
    {
      "package.json": pkg({ "#lib/*": "./src/*" }),
      "src/price.svg": ""
    },
    ["src/price.svg"]
  )
  testImport(
    "follows a name to an alias of the tsconfig",
    "#rules",
    {
      "package.json": pkg({ "#rules": "rules" }),
      "tsconfig.json": tsconfig({ paths: { rules: ["./src/tax.ts"] } }),
      "src/tax.ts": ""
    },
    ["src/tax.ts"]
  )
  testImport(
    "follows a built file to its source",
    "#price",
    {
      "package.json": pkg({ "#price": "./dist/price.js" }),
      "src/price.ts": ""
    },
    ["src/price.ts"]
  )
  testImport(
    "follows a name to a package of the workspace",
    "#rules",
    {
      "package.json": JSON.stringify({
        workspaces: ["packages/*"],
        imports: { "#rules": "@shop/rules/tax" }
      }),
      "packages/rules/package.json": '{ "name": "@shop/rules" }',
      "packages/rules/tax.ts": ""
    },
    ["packages/rules/tax.ts"]
  )
  testImport(
    "follows a name to a built file beside one for Node",
    "#fs",
    {
      "package.json": pkg({
        "#fs": { node: "node:fs", default: "./dist/fs.js" }
      }),
      "dist/fs.js": "",
      "src/fs.ts": ""
    },
    ["dist/fs.js", "src/fs.ts"]
  )
  testImport(
    "says nothing of a name while one of its targets is from elsewhere",
    "#fs",
    {
      "package.json": pkg({ "#fs": { node: "node:fs", default: "./gone.js" } })
    },
    []
  )
  testImport(
    "says nothing of a name for an installed package or for Node",
    "#fs",
    {
      "package.json": JSON.stringify({
        dependencies: { memfs: "^4" },
        imports: { "#fs": { browser: "memfs", default: "node:fs" } }
      })
    },
    []
  )

  it("warns about a name that is not there, or that names no file", () => {
    const { warnings } = scanProject({
      "package.json": pkg({ "#gone": "./src/gone.ts" }),
      "src/main.ts": "import '#gone'\nimport '#nope'\n"
    })
    expect(warnings).toEqual([
      expect.stringContaining(": #gone in src/main.ts\n"),
      expect.stringMatching(UNKNOWN)
    ])
    expect(warnings[1]).toContain(": #nope in src/main.ts\n")
  })

  it("does not go round a name that names itself", () => {
    const { warnings } = scanProject({
      "package.json": pkg({ "#a": "#a" }),
      "src/main.ts": "import '#a'\n"
    })
    expect(warnings).toEqual([expect.stringMatching(UNKNOWN)])
  })
})
