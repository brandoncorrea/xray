import { mkdirSync, rmSync, symlinkSync } from "node:fs"
import { basename, join } from "node:path"

import { describe, expect, it } from "vitest"

import { DEFAULTS } from "../src/config.js"
import { scan } from "../src/scan.js"
import { setupFixture } from "./helpers/fixtures.js"
import { scanProject } from "./helpers/scanning.js"

const MAY_BE_SHORT = "so dependencies, dependents and tests may be short"
const MISSING = `xray: warning: some imports name no file that xray can find, ${MAY_BE_SHORT}: `
const BUILT =
  "xray: warning: some imports name a built file whose source xray " +
  `cannot find, ${MAY_BE_SHORT}: `
const UNKNOWN =
  "xray: warning: some imports name no package or alias that xray can find " +
  `in a package.json or a tsconfig.json, ${MAY_BE_SHORT}: `

// A garden shop: the web app uses the tools package by name
const ROOT = JSON.stringify({
  name: "garden",
  workspaces: ["apps/*", "packages/*"]
})
const WEB = manifest("@garden/web", {
  dependencies: { "@garden/tools": "workspace:*" }
})
const MAIN = "apps/web/src/main.ts"

function manifest(name, fields = {}) {
  return JSON.stringify({ name, ...fields })
}

function shop(files) {
  return {
    "package.json": ROOT,
    "apps/web/package.json": WEB,
    "packages/tools/package.json": manifest("@garden/tools", {
      exports: { "./*": "./src/*.ts" }
    }),
    "packages/tools/src/spade.ts": "",
    ...files
  }
}

describe("scan on a workspace", () => {
  function testFollows(name, files, target = "packages/tools/src/spade.ts") {
    it(name, () => {
      const { index, warnings } = scanProject(
        shop({
          [MAIN]: "import '@garden/tools/spade'\n",
          ...files
        })
      )
      expect(index[MAIN].dependencies).toEqual([target])
      expect(index[target].dependents).toEqual([MAIN])
      expect(warnings).toEqual([])
    })
  }

  describe("finding the package", () => {
    testFollows("follows the workspaces in the root's package.json", {})
    testFollows("follows workspaces written as { packages }", {
      "package.json": '{ "workspaces": { "packages": ["packages/*"] } }'
    })
    testFollows("follows a package named by its own folder", {
      "package.json": '{ "workspaces": ["./packages/tools"] }'
    })
    for (const pattern of [".\\packages\\*", "/packages/*"]) {
      testFollows(`takes ${pattern} for packages/*, as npm does`, {
        "package.json": JSON.stringify({ workspaces: [pattern] })
      })
    }
    testFollows("reads a package.json that starts with a byte order mark", {
      "package.json": `\uFEFF${ROOT}`
    })
    testFollows("takes what else a list may hold for no pattern", {
      "pnpm-workspace.yaml": "packages:\n  - 1\n  - packages/*\n"
    })
    testFollows("follows a package at any depth under **", {
      "package.json": '{ "workspaces": ["packages/**"] }',
      "packages/tools/package.json": "{}",
      "packages/tools/src/package.json": manifest("@garden/tools")
    })
    testFollows("takes no package installed in a package for one of its own", {
      "package.json": '{ "workspaces": ["packages/**"] }',
      "packages/kit/node_modules/@garden/tools/package.json": manifest(
        "@garden/tools",
        { exports: { "./*": "./*.js" } }
      ),
      "packages/kit/node_modules/@garden/tools/spade.js": ""
    })
    testFollows(
      "keeps to its own package when another of that name is installed",
      {
        "apps/web/node_modules/@garden/tools/package.json": manifest(
          "@garden/tools",
          { exports: { "./*": "./*.js" } }
        ),
        "apps/web/node_modules/@garden/tools/spade.js": ""
      }
    )
    it("takes no package installed in one of its own for what another means", () => {
      const { warnings } = scanProject({
        "package.json": '{ "workspaces": ["packages/**"] }',
        "main.js": "import 'hoe'\n",
        "packages/kit/node_modules/hoe/package.json": manifest("hoe"),
        "packages/kit/node_modules/hoe/index.js": ""
      })
      expect(warnings).toEqual([`${UNKNOWN}hoe in main.js\n`])
    })
    testFollows(
      "takes a folder for its own that is not quite node_modules",
      {
        "packages/tools/package.json": "{}",
        "packages/node_modules-tools/package.json": manifest("@garden/tools", {
          exports: { "./*": "./*.ts" }
        }),
        "packages/node_modules-tools/spade.ts": ""
      },
      "packages/node_modules-tools/spade.ts"
    )
    testFollows("follows the packages that lerna.json lists", {
      "package.json": "{}",
      "lerna.json": '{ "packages": ["packages/*"] }'
    })
    testFollows("follows a package a later pattern adds again", {
      "package.json":
        '{ "workspaces": ["packages/*", "!packages/*", "packages/tools"] }'
    })
    testFollows("follows a package asked for by version", {
      "apps/web/package.json": manifest("@garden/web", {
        dependencies: { "@garden/tools": "^1.0.0" }
      })
    })
    testFollows("follows a name without a scope", {
      [MAIN]: "import 'tools/spade'\n",
      "packages/tools/package.json": manifest("tools", {
        exports: { "./*": "./src/*.ts" }
      })
    })
    testFollows("follows import(), require() and types by name", {
      [MAIN]: [
        "type Spade = import('@garden/tools/spade').Spade",
        "export const load = () => import('@garden/tools/spade')",
        "export const tool = require('@garden/tools/spade')"
      ].join("\n")
    })

    const pnpmLists = {
      "a block list": "packages:\n  - 'apps/*'\n  - \"packages/*\"\n",
      "a list that is not indented": "packages:\n- apps/*\n- packages/*\n",
      "a list between other settings, with comments": [
        "# the shop",
        "nodeLinker: isolated",
        "packages: # all of them",
        "",
        "  # programs",
        "  - apps/* # the web app",
        "  - packages/*",
        "catalog:",
        "  vite: ^8.0.0",
        ""
      ].join("\n"),
      "a list on one line": "packages: [\"apps/*\", 'packages/*']\n",
      "a list in brackets over several lines":
        "packages: [\n  apps/*,\n  packages/*\n]\n",
      "braces that hold a comma": "packages: ['{apps,packages}/*']\n",
      "Windows line ends": "packages:\r\n  - apps/*\r\n  - packages/*\r\n",
      "a byte order mark": "\uFEFFpackages:\n  - packages/*\n",
      "a name for the list": "all: &all [packages/*]\npackages: *all\n"
    }
    for (const [form, yaml] of Object.entries(pnpmLists)) {
      testFollows(`follows pnpm-workspace.yaml: ${form}`, {
        "package.json": "{}",
        "pnpm-workspace.yaml": yaml
      })
    }

    it("leaves out what a pattern with ! takes away", () => {
      const { index, warnings } = scanProject(
        shop({
          [MAIN]: "import '@garden/tools/spade'\n",
          "package.json": "{}",
          "pnpm-workspace.yaml":
            "packages:\n  - packages/*\n  - '!./packages/tools'\n"
        })
      )
      expect(index[MAIN].dependencies).toEqual([])
      expect(warnings).toEqual([`${UNKNOWN}@garden/tools/spade in ${MAIN}\n`])
    })

    describe("by patterns that could keep it busy", () => {
      const TOO_LONG =
        "xray: warning: some patterns of the workspace in <project> " +
        `would take too long to look for, ${MAY_BE_SHORT}: `
      const MANY = "a".repeat(100)

      function scanShop(workspaces, folder = "packages/tools") {
        const { index, warnings } = scanProject({
          "package.json": JSON.stringify({ workspaces }),
          "apps/web/package.json": WEB,
          [`${folder}/package.json`]: manifest("@garden/tools"),
          [`${folder}/spade.ts`]: "",
          [MAIN]: "import '@garden/tools/spade'\n"
        })
        return { dependencies: index[MAIN].dependencies, warnings }
      }

      // There are very many ways to divide such a name among the parts of the
      // pattern. A matcher that tries them one by one takes longer than a test
      // may, or for ever.
      it.each([
        ["many *", "*a*a*a*a*b", `${MANY}b`],
        ["choices that begin alike", "+(a|aa)b", `${MANY}b`],
        ["a * that repeats", "+(*)b", `${MANY}b`],
        ["a group in one that repeats", "*(@(a|aa))b", `${MANY}b`],
        ["many !( )", `a${"!(b)".repeat(5)}c`, `${MANY}c`],
        ["many ?( )", `${"?(a)".repeat(100)}${MANY}b`, `${MANY}b`],
        [
          "many * after a [ that nothing closes",
          "[*a*a*a*a*a*[:alpha:]b",
          `[${"a".repeat(130)}b`
        ],
        ["groups in groups", "a!(!(!(!(+(a|aa)))))", MANY]
      ])("follows one with %s", (_, pattern, folder) => {
        const { dependencies, warnings } = scanShop([pattern], folder)
        expect(dependencies).toEqual([`${folder}/spade.ts`])
        expect(warnings).toEqual([])
        expect(scanShop([pattern], `${folder}!`).dependencies).toEqual([])
      })

      // Node's glob takes each **/.. for two patterns
      it("follows others beside one with many **/..", () => {
        const pattern = `${"**/../a/b/".repeat(14)}c`
        const { dependencies, warnings } = scanShop([pattern, "packages/*"])
        expect(dependencies).toEqual(["packages/tools/spade.ts"])
        expect(warnings).toEqual([])
      })

      it.each([
        ["a very long range", "{1..99999999}"],
        ["very many lists", "{a,b}".repeat(15)],
        ["lists between braces that are none", "{}{1..150}),{1..150}}"]
      ])(
        "leaves out one with %s, says so, and follows the others",
        (_, pattern) => {
          const { dependencies, warnings } = scanShop([
            pattern,
            `!${pattern}`,
            "{apps,packages}/*"
          ])
          expect(dependencies).toEqual(["packages/tools/spade.ts"])
          expect(warnings).toEqual([`${TOO_LONG}${pattern}, !${pattern}\n`])
        }
      )

      // A list of two stands for their characters and one more for each
      it("counts what all the lists together stand for", () => {
        const half = `{${"a".repeat(24_990)},packages}`
        const names = [half, `!${half.replace("packages", "elsewher")}`]
        const lists = "{apps,packages}/*"
        expect(scanShop([...names, lists]).warnings).toContain(
          `${TOO_LONG}${lists}\n`
        )
        expect(scanShop([...names, "packages/*"]).dependencies).toEqual([
          "packages/tools/spade.ts"
        ])
        expect(
          scanShop([names[0], names[1].replace("elsewher", "elsewhere")])
            .warnings
        ).toContain(`${TOO_LONG}!{${"a".repeat(78)}…\n`)
      })

      it("counts nothing for patterns without lists", () => {
        const { dependencies, warnings } = scanShop([
          "a".repeat(50_000),
          "{apps,packages}/*"
        ])
        expect(dependencies).toEqual(["packages/tools/spade.ts"])
        expect(warnings).toEqual([])
      })

      it("leaves out one that is very long itself, and follows the others", () => {
        const { dependencies, warnings } = scanShop([
          "a".repeat(500_001),
          "packages/*"
        ])
        expect(dependencies).toEqual(["packages/tools/spade.ts"])
        expect(warnings).toEqual([`${TOO_LONG}${"a".repeat(80)}…\n`])
      })

      it("reads no more lists after ten that are too long", () => {
        const lists = "{apps,packages}/*"
        const tooLong = Array(10).fill("{1..99999999}")
        expect(scanShop([...tooLong.slice(1), lists]).dependencies).toEqual([
          "packages/tools/spade.ts"
        ])
        expect(scanShop([...tooLong, lists]).dependencies).toEqual([])
        const { dependencies, warnings } = scanShop([...tooLong, "packages/*"])
        expect(dependencies).toEqual(["packages/tools/spade.ts"])
        expect(warnings).toEqual([`${TOO_LONG}${tooLong.join(", ")}\n`])
      })

      describe("with folders whose names take long to look at", () => {
        // Each of the folders takes some 10 million steps for it
        const slow = `{1..2400}${"*a".repeat(4)}*`

        function scanWoods(workspaces) {
          const { index, warnings } = scanProject({
            "package.json": JSON.stringify({ workspaces }),
            "packages/tools/package.json": manifest("@garden/tools"),
            "packages/tools/spade.ts": "",
            "main.ts": "import '@garden/tools/spade'\n",
            ...Object.fromEntries(
              ["b", "c", "d", "e"].map(end => [
                `${"a".repeat(240)}${end}/notes.txt`,
                ""
              ])
            )
          })
          return { dependencies: index["main.ts"].dependencies, warnings }
        }

        it("stops at one that takes too many steps, and names all from there", () => {
          const { dependencies, warnings } = scanWoods([
            "packages/*",
            slow,
            "!packages/*",
            "{1..99999999}"
          ])
          expect(dependencies).toEqual(["packages/tools/spade.ts"])
          expect(warnings).toEqual([
            `${TOO_LONG}${slow}, !packages/*, {1..99999999}\n`
          ])
        })

        it("follows none after that, also one that is quick", () => {
          expect(scanWoods([slow, "packages/*"]).dependencies).toEqual([])
        })

        it("counts the steps of all patterns together", () => {
          const half = slow.replace("2400", "300")
          expect(scanWoods([half, "packages/*", half])).toEqual({
            dependencies: ["packages/tools/spade.ts"],
            warnings: [`${TOO_LONG}${half}\n`]
          })
        })
      })

      it("names one of 80 characters in full", () => {
        const longest = `{1..99999999}${"b".repeat(67)}`
        const { warnings } = scanShop([longest, `${longest}c`, "packages/*"])
        expect(warnings).toEqual([`${TOO_LONG}${longest}, ${longest}…\n`])
      })

      it.each([
        ["a list of very many folders", names => names],
        ["them in braces", names => [`{${names}}`]]
      ])("follows %s", (_, patternsFor) => {
        const names = Array.from(
          { length: 1200 },
          (_, index) => `apps/app-${index}`
        )
        const { dependencies, warnings } = scanShop(
          patternsFor([...names, "packages/tools"])
        )
        expect(dependencies).toEqual(["packages/tools/spade.ts"])
        expect(warnings).toEqual([])
      })
    })

    it("passes over a folder that is called package.json", () => {
      const { index, warnings } = scanProject(
        shop({
          [MAIN]: "import '@garden/tools/spade'\n",
          "packages/odd/package.json/notes.txt": ""
        })
      )
      expect(index[MAIN].dependencies).toEqual(["packages/tools/src/spade.ts"])
      expect(warnings).toEqual([])
    })

    it("reads no other list of pnpm-workspace.yaml", () => {
      const { index } = scanProject(
        shop({
          [MAIN]: "import '@garden/tools/spade'\n",
          "package.json": "{}",
          "pnpm-workspace.yaml":
            "packages:\n  - apps/*\nneverBuiltDependencies:\n  - packages/*\n"
        })
      )
      expect(index[MAIN].dependencies).toEqual([])
    })

    it("warns of a pnpm-workspace.yaml that cannot be read, on one line", () => {
      const { warnings } = scanProject({
        "pnpm-workspace.yaml": "packages: [\n"
      })
      expect(warnings).toEqual([
        expect.stringMatching(
          /^xray: warning: failed to read <project>\/pnpm-workspace\.yaml: .* at line 2, column 1\n$/
        )
      ])
    })

    it("gives the whole reason when that has a colon in it", () => {
      const { warnings } = scanProject(
        shop({
          [MAIN]: "import '@garden/tools/spade'\n",
          "packages/tools/package.json": '{ "name": }'
        })
      )
      expect(warnings).toContain(
        "xray: warning: failed to read <project>/packages/tools/package.json: " +
          `Unexpected token '}', "{ "name": }" is not valid JSON\n`
      )
    })

    it("warns once of a package.json that cannot be read", () => {
      const { index, warnings } = scanProject(
        shop({
          [MAIN]: "import '@garden/tools/spade'\n",
          "apps/web/src/other.ts": "import '@garden/tools/spade'\n",
          "packages/tools/package.json": '{ "name": ',
          // which reads it once more, for the main file of the folder
          "packages/tools/tests/spade.js": "import '..'\n",
          "packages/tools/index.js": ""
        })
      )
      expect(index[MAIN].dependencies).toEqual([])
      expect(warnings[0]).toMatch(
        /^xray: warning: failed to read <project>\/packages\/tools\/package\.json: .*JSON.*\n$/
      )
      expect(warnings.slice(1)).toEqual([
        `${UNKNOWN}@garden/tools/spade in ${MAIN}, @garden/tools/spade in apps/web/src/other.ts\n`
      ])
    })

    it("finds a package by its own name, and by no other", () => {
      const { index, warnings } = scanProject({
        "package.json": manifest("rake", { exports: "./src/rake.js" }),
        "src/rake.js": "",
        "test/rake.js": "import 'rake'\nimport 'rakes'\n"
      })
      expect(index["test/rake.js"].dependencies).toEqual(["src/rake.js"])
      expect(warnings).toEqual([`${UNKNOWN}rakes in test/rake.js\n`])
    })

    it("finds the root by name only from its own files", () => {
      const { index } = scanProject(
        shop({
          "package.json": JSON.stringify({
            name: "garden",
            workspaces: ["apps/*"],
            exports: "./index.js"
          }),
          "index.js": "",
          "e2e/open.js": "import 'garden'\n",
          [MAIN]: "import 'garden'\n"
        })
      )
      expect(index["index.js"].dependents).toEqual(["e2e/open.js"])
    })

    it("takes the package from the nearest workspace", () => {
      const files = {
        "package.json": '{ "workspaces": ["tools"] }',
        "tools/package.json": manifest("tools", { exports: "./outer.js" }),
        "tools/outer.js": "",
        "shed/package.json": '{ "workspaces": ["tools"] }',
        "shed/tools/package.json": manifest("tools", { exports: "./inner.js" }),
        "shed/tools/inner.js": "",
        "shed/main.js": "import 'tools'\n",
        "main.js": "import 'tools'\n"
      }
      const { index } = scanProject(files)
      expect(index["shed/main.js"].dependencies).toEqual([
        "shed/tools/inner.js"
      ])
      expect(index["main.js"].dependencies).toEqual(["tools/outer.js"])
    })

    it("lists the files of each package that has the name, in alphabetical order", () => {
      const tools = manifest("@garden/tools", { exports: "./spade.ts" })
      const { index, warnings } = scanProject(
        shop({
          "package.json": '{ "workspaces": ["packages/z", "packages/*"] }',
          [MAIN]: "import '@garden/tools'\n",
          "packages/tools/package.json": tools,
          "packages/tools/spade.ts": "",
          "packages/z/package.json": tools,
          "packages/z/spade.ts": ""
        })
      )
      expect(index[MAIN].dependencies).toEqual([
        "packages/tools/spade.ts",
        "packages/z/spade.ts"
      ])
      expect(warnings).toEqual([])
    })

    testFollows(
      "prefers a dependency on a folder to a workspace package",
      {
        "apps/web/package.json": manifest("@garden/web", {
          dependencies: { "@garden/tools": "file:../../old" }
        }),
        "old/package.json": manifest("@garden/tools", {
          exports: { "./*": "./*.ts" }
        }),
        "old/spade.ts": ""
      },
      "old/spade.ts"
    )
    it("prefers it in the root of the workspace as well", () => {
      const { index } = scanProject(
        shop({
          "package.json": JSON.stringify({
            workspaces: ["packages/*"],
            dependencies: { "@garden/tools": "file:old" }
          }),
          "main.js": "import '@garden/tools/spade'\n",
          "old/package.json": manifest("@garden/tools"),
          "old/spade.js": ""
        })
      )
      expect(index["main.js"].dependencies).toEqual(["old/spade.js"])
    })
    for (const range of ["workspace:@garden/tools@*", "npm:@garden/tools@^1"]) {
      testFollows(`follows ${range} to the package under another name`, {
        [MAIN]: "import 'toolbox/spade'\n",
        "apps/web/package.json": manifest("@garden/web", {
          dependencies: { toolbox: range }
        })
      })
    }

    testFollows("follows such a name to a package without a scope", {
      [MAIN]: "import 'toolbox/spade'\n",
      "apps/web/package.json": manifest("@garden/web", {
        dependencies: { toolbox: "workspace:tools@*" }
      }),
      "packages/tools/package.json": manifest("tools", {
        exports: { "./*": "./src/*.ts" }
      })
    })
    for (const range of ["npm:hoe@^1", "file:hoe.tgz"]) {
      it(`leaves ${range} to those who install it`, () => {
        const { index, warnings } = scanProject({
          "package.json": manifest("web", { dependencies: { toolbox: range } }),
          "main.js": "import 'toolbox'\n",
          "hoe.tgz": ""
        })
        expect(index["main.js"].dependencies).toEqual([])
        expect(warnings).toEqual([])
      })
    }

    // A patch, as Yarn writes one, names what it changes further on
    it("leaves a patched package to those who install it", () => {
      const { index, warnings } = scanProject(
        shop({
          [MAIN]: "import 'toolbox/spade'\n",
          "apps/web/package.json": manifest("@garden/web", {
            dependencies: {
              toolbox: "patch:toolbox@npm:@garden/tools@1.0.0#./toolbox.patch"
            }
          })
        })
      )
      expect(index[MAIN].dependencies).toEqual([])
      expect(warnings).toEqual([])
    })

    for (const start of ["file:", "link:", "portal:", "workspace:", ""]) {
      it(`follows a dependency on ${start}../a-folder, without a workspace`, () => {
        const { index, warnings } = scanProject({
          "web/package.json": manifest("web", {
            devDependencies: { hoe: `${start}../tools/hoe` }
          }),
          "web/main.js": "import 'hoe'\n",
          "tools/hoe/package.json": manifest("hoe-tool", {
            exports: "./hoe.js"
          }),
          "tools/hoe/hoe.js": ""
        })
        expect(index["web/main.js"].dependencies).toEqual(["tools/hoe/hoe.js"])
        expect(warnings).toEqual([])
      })
    }
  })

  it("follows a dependency on a folder with an @ in its path", () => {
    const { index } = scanProject({
      "web/package.json": manifest("web", {
        dependencies: { hoe: "workspace:../@tools/hoe" }
      }),
      "web/main.js": "import 'hoe'\n",
      "@tools/hoe/index.js": ""
    })
    expect(index["web/main.js"].dependencies).toEqual(["@tools/hoe/index.js"])
  })

  it("follows a dependency on a folder without a package.json", () => {
    const { index } = scanProject({
      "package.json": manifest("web", {
        dependencies: { hoe: "link:tools/hoe" }
      }),
      "main.js": "import 'hoe'\nimport 'hoe/handle.js'\n",
      "tools/hoe/index.js": "",
      "tools/hoe/handle.js": ""
    })
    expect(index["main.js"].dependencies).toEqual([
      "tools/hoe/index.js",
      "tools/hoe/handle.js"
    ])
  })

  describe("installed", () => {
    // Gives web/main.js an import of hoe, and makes the path `linked` a link
    // to the folder in tools/ that has its name
    function scanInstalled(files, linked) {
      const root = setupFixture({
        "web/package.json": manifest("web", {
          dependencies: { hoe: "^1.0.0" }
        }),
        "web/src/main.js": "import 'hoe'\n",
        "tools/hoe/package.json": manifest("hoe-tool", { exports: "./hoe.js" }),
        "tools/hoe/hoe.js": "",
        ...files
      })
      try {
        if (linked) {
          mkdirSync(join(root, linked, ".."), { recursive: true })
          symlinkSync(
            join(root, "tools", basename(linked)),
            join(root, linked),
            "junction"
          )
        }
        return scan(root, {}, DEFAULTS)
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }

    for (const folder of ["web/node_modules", "node_modules"]) {
      it(`follows a link in ${folder} to a package of the project`, () => {
        const index = scanInstalled({}, `${folder}/hoe`)
        expect(index["web/src/main.js"].dependencies).toEqual([
          "tools/hoe/hoe.js"
        ])
      })
    }

    it("follows a link to a folder without a package.json", () => {
      const index = scanInstalled(
        {
          "web/src/main.js": "import 'hoes'\n",
          "tools/hoes/index.js": ""
        },
        "node_modules/hoes"
      )
      expect(index["web/src/main.js"].dependencies).toEqual([
        "tools/hoes/index.js"
      ])
    })

    it("prefers the link to what the workspace says", () => {
      const index = scanInstalled(
        {
          "package.json": '{ "workspaces": ["packages/*"] }',
          "packages/hoe/package.json": manifest("hoe", { exports: "./hoe.js" }),
          "packages/hoe/hoe.js": ""
        },
        "node_modules/hoe"
      )
      expect(index["web/src/main.js"].dependencies).toEqual([
        "tools/hoe/hoe.js"
      ])
    })

    it("leaves a package from elsewhere alone", () => {
      const index = scanInstalled({
        "web/node_modules/hoe/package.json": manifest("hoe"),
        "web/node_modules/hoe/index.js": ""
      })
      expect(index["web/src/main.js"].dependencies).toEqual([])
    })
  })

  describe("finding the file in the package", () => {
    function testPackage(
      name,
      fields,
      files,
      specifier,
      dependencies,
      others = {}
    ) {
      it(name, () => {
        const { index, warnings } = scanProject({
          "package.json": ROOT,
          [MAIN]: `import '${specifier}'\n`,
          "packages/tools/package.json": manifest("@garden/tools", fields),
          ...Object.fromEntries(
            files.map(file => [`packages/tools/${file}`, ""])
          ),
          ...others
        })
        expect(index[MAIN].dependencies).toEqual(
          dependencies.map(file => `packages/tools/${file}`)
        )
        expect(warnings).toEqual([])
      })
    }

    testPackage(
      "follows exports to the package itself",
      { exports: "./src/index.ts" },
      ["src/index.ts"],
      "@garden/tools",
      ["src/index.ts"]
    )
    testPackage(
      "lists the file of each condition that is there",
      {
        exports: {
          types: "./types/a.d.ts",
          browser: "./web.js",
          import: "./a.mjs",
          default: "./a.js"
        }
      },
      ["types/a.d.ts", "web.js", "a.js"],
      "@garden/tools",
      ["types/a.d.ts", "web.js", "a.js"]
    )
    testPackage(
      "lists the file of a condition after a default whose file is missing",
      { exports: { default: "./gone.js", browser: "./src/web.js" } },
      ["src/web.js"],
      "@garden/tools",
      ["src/web.js"]
    )
    testPackage(
      "lists a file two conditions name once",
      { exports: { import: "./a.js", require: "./a.js" } },
      ["a.js"],
      "@garden/tools",
      ["a.js"]
    )
    testPackage(
      "finds the TypeScript source of an exported .js file",
      { exports: "./index.js" },
      ["index.ts"],
      "@garden/tools",
      ["index.ts"]
    )

    testPackage(
      "follows the main file without exports",
      { main: "./tools.js" },
      ["tools.js", "index.js"],
      "@garden/tools",
      ["tools.js"]
    )
    testPackage(
      "lists each of the main files for types, bundlers and the rest",
      {
        types: "a.d.ts",
        typings: "b.d.ts",
        main: "c.js",
        module: "d.js",
        browser: "e.js",
        source: "f.ts"
      },
      ["a.d.ts", "b.d.ts", "c.js", "d.js", "e.js", "f.ts"],
      "@garden/tools",
      ["b.d.ts", "c.js", "a.d.ts", "d.js", "e.js", "f.ts"]
    )
    testPackage(
      "reads no path in a browser field that is a table",
      { main: "./a.js", browser: { "./a.js": "./b.js" } },
      ["a.js", "b.js"],
      "@garden/tools",
      ["a.js"]
    )
    testPackage(
      "follows index without exports or a main file",
      {},
      ["index.ts"],
      "@garden/tools",
      ["index.ts"]
    )
    testPackage(
      "follows a path in a package without exports",
      { main: "./a.js" },
      ["src/spade.ts"],
      "@garden/tools/src/spade.ts",
      ["src/spade.ts"]
    )
    testPackage(
      "adds the extension to a path in a package without exports",
      {},
      ["src/spade.ts"],
      "@garden/tools/src/spade",
      ["src/spade.ts"]
    )
    testPackage(
      "takes exports: null for none",
      { exports: null, main: "./a.js" },
      ["a.js"],
      "@garden/tools",
      ["a.js"]
    )

    for (const folder of [
      "dist",
      "build",
      "lib",
      "out",
      "types",
      "esm",
      "cjs",
      "es"
    ]) {
      testPackage(
        `lists the source of a file built into ${folder}/`,
        { exports: { "./*": `./${folder}/*.js` } },
        ["src/spade.ts"],
        "@garden/tools/spade",
        ["src/spade.ts"]
      )
    }
    testPackage(
      "lists the built file as well when it is there",
      {
        exports: { "./*": { types: "./dist/*.d.ts", default: "./dist/*.js" } }
      },
      ["dist/spade.js", "src/spade.ts"],
      "@garden/tools/spade",
      ["dist/spade.js", "src/spade.ts"]
    )
    testPackage(
      "finds the source through folders for formats",
      { exports: "./dist/esm/index.mjs" },
      ["src/index.ts"],
      "@garden/tools",
      ["src/index.ts"]
    )
    testPackage(
      "finds the source of a build that keeps the src folder",
      { main: "./dist/src/index.js" },
      ["src/index.ts"],
      "@garden/tools",
      ["src/index.ts"]
    )

    const compiled = compilerOptions => ({
      "packages/tools/tsconfig.json": JSON.stringify({ compilerOptions })
    })
    testPackage(
      "finds the source by outDir and rootDir of a tsconfig",
      { exports: "./dist/a/index.js" },
      ["source/a/index.ts", "src/a/index.ts"],
      "@garden/tools",
      ["source/a/index.ts"],
      compiled({ outDir: "./dist", rootDir: "./source" })
    )
    testPackage(
      "takes the index of a package whose types lack an extension, as TypeScript does in an ES module",
      { main: "./start.ts", types: "./shapes" },
      ["start.ts", "shapes.d.ts", "index.js"],
      "@garden/tools",
      ["shapes.d.ts", "start.ts", "index.js"]
    )
    testPackage(
      "takes a declaration for the source of one that is copied",
      { exports: { types: "./dist/shapes.d.ts" } },
      ["src/shapes.d.ts"],
      "@garden/tools",
      ["src/shapes.d.ts"]
    )
    testPackage(
      "finds the source by declarationDir, in src or beside it without a rootDir",
      { types: "./declared/a.d.ts" },
      ["a.ts", "src/a.ts"],
      "@garden/tools",
      ["src/a.ts", "a.ts"],
      compiled({ declarationDir: "declared" })
    )
    testPackage(
      "finds a source that is not in src when there is no rootDir",
      { main: "./compiled/index.js" },
      ["index.ts"],
      "@garden/tools",
      ["index.ts"],
      compiled({ outDir: "compiled" })
    )
    for (const name of ["tsconfig.build.json", "tsconfig-cjs.json"]) {
      testPackage(
        `reads outDir from ${name}`,
        { main: "./compiled/index.js" },
        ["src/index.ts"],
        "@garden/tools",
        ["src/index.ts"],
        {
          [`packages/tools/${name}`]:
            '{ "compilerOptions": { "outDir": "compiled" } }'
        }
      )
    }
    for (const name of ["my-tsconfig.json", "tsconfig.json.old"]) {
      testPackage(
        `reads no outDir from ${name}`,
        { main: "./compiled/index.js" },
        ["compiled/index.js", "src/index.ts"],
        "@garden/tools",
        ["compiled/index.js"],
        {
          [`packages/tools/${name}`]:
            '{ "compilerOptions": { "outDir": "compiled" } }'
        }
      )
    }
    for (const folder of ["src/build", "builder"]) {
      testPackage(
        `misses no source for a file in ${folder}/, where no build writes`,
        { exports: { node: `./${folder}/gone.js`, default: "./start.js" } },
        ["start.js"],
        "@garden/tools",
        ["start.js"]
      )
    }
    testPackage(
      "finds no source for a file outside outDir",
      { main: "./compiled/index.js" },
      ["compiled/index.js", "src/index.ts"],
      "@garden/tools",
      ["compiled/index.js"],
      compiled({ outDir: "./other" })
    )

    testPackage(
      "takes no other file for the source of one without",
      { main: "./rake.js" },
      ["rake.js", "src/index.ts"],
      "@garden/tools",
      ["rake.js"],
      compiled({ outDir: ".", rootDir: "src" })
    )

    testPackage(
      "finds the source of a file that a build has marked",
      {
        exports: {
          browser: "./dist/spade.global.min.js",
          default: "./dist/spade.js"
        }
      },
      ["src/spade.ts"],
      "@garden/tools",
      ["src/spade.ts"]
    )
    testPackage(
      "finds the source of a file with nine endings",
      { main: "./dist/spade.1.2.3.4.5.6.7.8.js" },
      ["src/spade.ts"],
      "@garden/tools",
      ["src/spade.ts"]
    )
    testPackage(
      "finds a source with a mark of its own",
      { main: "./dist/spade.global.min.js" },
      ["src/spade.global.ts", "src/spade.ts"],
      "@garden/tools",
      ["src/spade.global.ts"]
    )
    testPackage(
      "finds the source of a file that is copied",
      { exports: "./dist/spade.json" },
      ["src/spade.json"],
      "@garden/tools",
      ["src/spade.json"]
    )
    testPackage(
      "finds the source in a lib folder that keeps the src folder",
      { main: "./lib/src/index.js" },
      ["src/index.ts"],
      "@garden/tools",
      ["src/index.ts"]
    )
    for (const folder of ["tools/dist", "tools/lib", "distance", "library"]) {
      testPackage(
        `takes ${folder} for no output folder`,
        { main: `./${folder}/spade.js` },
        [`${folder}/spade.js`, "src/main.ts"],
        "@garden/tools",
        [`${folder}/spade.js`]
      )
    }
    testPackage(
      "finds a source that is in no folder of its own",
      { main: "./dist/spade.js" },
      ["spade.ts"],
      "@garden/tools",
      ["spade.ts"]
    )
    testPackage(
      "finds the source of a main folder that a build writes",
      { main: "./dist" },
      ["src/index.ts"],
      "@garden/tools",
      ["src/index.ts"]
    )
    testPackage(
      "takes a lib folder for sources in a package without src",
      { main: "./lib/spade.js" },
      ["lib/spade.js"],
      "@garden/tools",
      ["lib/spade.js"]
    )
    testPackage(
      "takes a file beside its source for no output folder",
      { main: "./spade.js" },
      ["spade.js"],
      "@garden/tools",
      ["spade.js"],
      compiled({ outDir: "." })
    )
    testPackage(
      "misses no source of a file that is no script",
      { exports: "./dist/spade.css" },
      ["dist/spade.css"],
      "@garden/tools",
      ["dist/spade.css"]
    )

    describe("warns that it cannot find the source of a built file", () => {
      function testLost(name, fields, files, others = {}) {
        for (const [when, built] of [
          ["before", []],
          ["after", files]
        ]) {
          it(`${name}, ${when} the build`, () => {
            const { warnings } = scanProject({
              "package.json": ROOT,
              [MAIN]: "import '@garden/tools'\n",
              "packages/tools/package.json": manifest("@garden/tools", fields),
              "packages/tools/src/main.ts": "",
              ...Object.fromEntries(
                built.map(file => [`packages/tools/${file}`, ""])
              ),
              ...others
            })
            expect(warnings).toEqual([
              built.length
                ? `${BUILT}@garden/tools in ${MAIN}\n`
                : `${MISSING}@garden/tools in ${MAIN}\n`
            ])
          })
        }
      }

      testLost("named by main", { main: "./dist/index.js" }, ["dist/index.js"])
      testLost("named by exports", { exports: "./lib/index.js" }, [
        "lib/index.js"
      ])
      testLost("beside a declaration alone", { main: "./dist/index.js" }, [
        "dist/index.js",
        "dist/index.d.ts"
      ])
      testLost("named without an extension", { main: "./dist/index" }, [
        "dist/index.js"
      ])
      testLost(
        "with more than nine endings to leave out",
        { main: "./dist/main.1.2.3.4.5.6.7.8.9.js" },
        ["dist/main.1.2.3.4.5.6.7.8.9.js"]
      )
      testLost(
        "beside another outDir",
        { main: "./lib/index.js" },
        ["lib/index.js"],
        compiled({ outDir: "compiled" })
      )
      testLost(
        "in the outDir and in no declarationDir",
        { main: "./compiled/index.js" },
        ["compiled/index.js"],
        compiled({ outDir: "compiled", declarationDir: "declared" })
      )
      testLost(
        "in the outDir of a tsconfig",
        { main: "./compiled/index.js" },
        ["compiled/index.js"],
        compiled({ outDir: "compiled" })
      )

      it("but not of a file beside which TypeScript puts its output", () => {
        const { warnings } = scanProject({
          "package.json": ROOT,
          [MAIN]: "import '@garden/tools'\n",
          "packages/tools/package.json": manifest("@garden/tools", {
            main: "./index.js"
          }),
          "packages/tools/index.js": "",
          "packages/tools/tsconfig.json":
            '{ "compilerOptions": { "rootDir": "src", "outDir": "." } }'
        })
        expect(warnings).toEqual([])
      })

      it("beside a file that needs no source", () => {
        const { warnings } = scanProject({
          "package.json": ROOT,
          [MAIN]: "import '@garden/tools'\n",
          "packages/tools/package.json": manifest("@garden/tools", {
            exports: { types: "./index.d.ts", default: "./dist/index.js" }
          }),
          "packages/tools/index.d.ts": ""
        })
        expect(warnings).toEqual([`${BUILT}@garden/tools in ${MAIN}\n`])
      })
    })

    describe("by typesVersions", () => {
      const typed = typesVersions => ({ typesVersions })
      testPackage(
        "follows a pattern",
        typed({ "*": { "*": ["./typed/*"] } }),
        ["typed/spade.d.ts", "spade.js"],
        "@garden/tools/spade",
        ["typed/spade.d.ts", "spade.js"]
      )
      testPackage(
        "follows it for the main types",
        { ...typed({ ">=5": { "*": ["ts5/*"] } }), types: "./spade.d.ts" },
        ["ts5/spade.d.ts", "spade.d.ts"],
        "@garden/tools",
        ["ts5/spade.d.ts", "spade.d.ts"]
      )
      testPackage(
        "follows it for index",
        typed({ "*": { index: ["ts5/start.d.ts"] } }),
        ["ts5/start.d.ts"],
        "@garden/tools",
        ["ts5/start.d.ts"]
      )
      for (const field of ["typings", "main"]) {
        testPackage(
          `follows it for ${field}`,
          {
            ...typed({ "*": { spade: ["ts5/spade.d.ts"] } }),
            [field]: "spade"
          },
          ["ts5/spade.d.ts"],
          "@garden/tools",
          ["ts5/spade.d.ts"]
        )
      }
      testPackage(
        "follows it for typings before types, as TypeScript does",
        {
          ...typed({
            "*": { spade: ["ts5/spade.d.ts"], hoe: ["ts5/hoe.d.ts"] }
          }),
          typings: "spade",
          types: "hoe"
        },
        ["ts5/spade.d.ts", "ts5/hoe.d.ts"],
        "@garden/tools",
        ["ts5/spade.d.ts"]
      )
      testPackage(
        "follows it beside exports, which older versions do not read",
        {
          ...typed({ "*": { spade: ["ts5/spade.d.ts"] } }),
          exports: { "./spade": "./spade.js" }
        },
        ["ts5/spade.d.ts", "spade.js"],
        "@garden/tools/spade",
        ["ts5/spade.d.ts", "spade.js"]
      )
      testPackage(
        "takes null for none",
        typed(null),
        ["index.ts"],
        "@garden/tools",
        ["index.ts"]
      )
      testPackage(
        "takes a version of null for none",
        typed({ "*": null }),
        ["index.ts"],
        "@garden/tools",
        ["index.ts"]
      )
    })

    it("warns about what exports leave out, as Node and TypeScript refuse it", () => {
      const { index, warnings } = scanProject(
        shop({
          [MAIN]: "import '@garden/tools'\nimport '@garden/tools/fork'\n"
        })
      )
      expect(index[MAIN].dependencies).toEqual([])
      expect(warnings).toEqual([
        `${MISSING}@garden/tools in ${MAIN}, @garden/tools/fork in ${MAIN}\n`
      ])
    })
  })

  describe("with a folder of it as the root", () => {
    it("follows names to files in the folder, and warns of those outside", () => {
      const { index, warnings } = scanProject(
        shop({
          "packages/tools/test/spade.ts": [
            "import '@garden/tools/spade'",
            "import '@garden/web/src/main.ts'"
          ].join("\n"),
          [MAIN]: ""
        }),
        { folder: "packages/tools" }
      )
      expect(index["src/spade.ts"].dependents).toEqual(["test/spade.ts"])
      expect(index["test/spade.ts"].dependencies).toEqual(["src/spade.ts"])
      expect(warnings[0]).toContain(
        ": @garden/web/src/main.ts in test/spade.ts\n"
      )
    })
  })
})

describe("scan on names of packages from elsewhere", () => {
  function testNames(name, files, specifiers, unknown = []) {
    it(name, () => {
      const { index, warnings } = scanProject({
        "src/main.ts": specifiers
          .map(specifier => `import '${specifier}'\n`)
          .join(""),
        ...files
      })
      expect(index["src/main.ts"].dependencies).toEqual([])
      expect(warnings).toEqual(
        unknown.length
          ? [
              `${UNKNOWN}${unknown.map(it => `${it} in src/main.ts`).join(", ")}\n`
            ]
          : []
      )
    })
  }

  testNames(
    "says nothing of packages that a package.json asks for",
    {
      "package.json": JSON.stringify({
        dependencies: { react: "^19.0.0", vue: "" },
        devDependencies: { "@vue/runtime": "^3.0.0" },
        peerDependencies: { three: "*" },
        optionalDependencies: { fsevents: "^2.0.0" }
      })
    },
    [
      "react",
      "vue",
      "react/jsx-runtime",
      "@vue/runtime/dom",
      "three",
      "fsevents"
    ]
  )
  testNames(
    "says nothing of packages that have a types package",
    {
      "package.json": JSON.stringify({
        devDependencies: { "@types/estree": "*", "@types/garden__hose": "*" }
      })
    },
    ["estree", "@garden/hose"]
  )
  testNames(
    "says nothing of packages that a folder above asks for or holds",
    {
      "package.json": '{ "dependencies": { "react": "^19.0.0" } }',
      "node_modules/scheduler/index.js": "",
      "src/package.json": "{}"
    },
    ["react", "scheduler"]
  )
  testNames(
    "says nothing of modules that come with a runtime",
    { "package.json": "{}" },
    [
      "fs",
      "fs/promises",
      "node:fs",
      "bun",
      "bun:test",
      "virtual:icons",
      "https://example.com/a.js"
    ]
  )
  testNames("says nothing of a name when there is no package.json", {}, [
    "react"
  ])
  testNames(
    "warns of names that no package.json asks for",
    { "package.json": '{ "dependencies": { "react": "^19.0.0" } }' },
    ["react", "components/menu", "@app/menu"],
    ["components/menu", "@app/menu"]
  )
  it("warns of a path on a drive, which only Windows can read", () => {
    const { warnings } = scanProject({
      "package.json": "{}",
      "src/main.ts": "import 'Z:/menu'\n"
    })
    expect(warnings).toEqual([
      expect.stringContaining("Z:/menu in src/main.ts")
    ])
  })
  testNames(
    "warns of names that no package can have, package.json or not",
    {},
    ["@/menu", "~/menu", "~menu", "#menu"],
    ["@/menu", "~/menu", "~menu", "#menu"]
  )
})
