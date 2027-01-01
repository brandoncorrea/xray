import { rmSync } from "node:fs"

import { afterEach, describe, expect, it, vi } from "vitest"

import manifest from "../package.json"
import { shownPath } from "../src/shownPath.js"
import { startXray } from "./helpers/command.js"
import { setupFixture } from "./helpers/fixtures.js"
import { HANG_LIMIT_MS } from "./helpers/hangLimit.js"
import { readBoth } from "./helpers/pipelines.js"

vi.setConfig({ testTimeout: HANG_LIMIT_MS })

// One file for each parser, and for each package that is loaded only when a
// project needs it
const GARDEN = {
  "package.json": '{ "name": "garden" }',
  "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
  "tsconfig.json": '{ "extends": "./tsconfig.base.json" }',
  "tsconfig.base.json":
    '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
  "packages/tools/package.json":
    '{ "name": "@garden/tools", "exports": "./spade.ts" }',
  "packages/tools/spade.ts": "export const spade: number = 1\n",
  "src/Page.astro":
    "---\nimport { spade } from '@garden/tools'\n---\n<p>{spade}</p>\n",
  "src/Bed.tsx":
    "import { dig } from '@/dig'\nexport const Bed = <p>{dig}</p>\n",
  "src/Row.jsx":
    "import { dig } from './dig'\nexport const Row = <i>{dig}</i>\n",
  "src/dig.js": "export const dig = () => {}\n",
  "src/jobs.ts":
    "import './dig.js'\nexport @logged class Job {}\nexport type Name = string\n"
}

const entry = fields => ({
  exports: [],
  reExports: [],
  dependencies: [],
  dependents: [],
  tests: [],
  ...fields
})

const GARDEN_INDEX = {
  "packages/tools/spade.ts": entry({
    exports: ["spade"],
    dependents: ["src/Page.astro"],
    lines: 1
  }),
  "src/Bed.tsx": entry({
    exports: ["Bed"],
    dependencies: ["src/dig.js"],
    lines: 2
  }),
  "src/Page.astro": entry({
    exports: ["default"],
    dependencies: ["packages/tools/spade.ts"],
    lines: 4
  }),
  "src/Row.jsx": entry({
    exports: ["Row"],
    dependencies: ["src/dig.js"],
    lines: 2
  }),
  "src/dig.js": entry({
    exports: ["dig"],
    dependents: ["src/Bed.tsx", "src/Row.jsx", "src/jobs.ts"],
    lines: 1
  }),
  "src/jobs.ts": entry({
    exports: ["Job", "Name"],
    dependencies: ["src/dig.js"],
    lines: 3
  })
}

describe("the command, in the folder of a project", () => {
  let root

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  async function runIn(files, args, signal) {
    root = setupFixture(files)
    const { stderr, ...rest } = await readBoth(
      startXray(args, { cwd: root, signal })
    )
    return { ...rest, stderr: stderr.replaceAll(shownPath(root), "<project>") }
  }

  it("reads every kind of file, and what the project says of itself", async ({
    signal
  }) => {
    const { status, stdout, stderr } = await runIn(GARDEN, [], signal)
    expect(stderr).toBe("")
    expect(JSON.parse(stdout)).toEqual(GARDEN_INDEX)
    expect(status).toBe(0)
  })

  it("says for each kind of file why it cannot be read", async ({ signal }) => {
    const { status, stderr } = await runIn(
      {
        "package.json": "{}",
        "pnpm-workspace.yaml": "packages: [\n",
        "a.astro": "---\nconst = 1\n---\n",
        "b.js": "const = 1\n",
        "c.ts": "const = 1\n"
      },
      [],
      signal
    )
    expect(stderr.match(/(?<=<project>\/)\S+: .*/g)).toEqual([
      "a.astro: Unexpected token (2:6)",
      "b.js: Unexpected token (1:6)",
      "c.ts: Unexpected token (1:6)",
      "pnpm-workspace.yaml: Flow sequence in block collection must be " +
        "sufficiently indented and end with a ] at line 2, column 1"
    ])
    expect(status).toBe(0)
  })

  it("loads a config that imports a file by an alias, and a package of the project", async ({
    signal
  }) => {
    const { status, stdout, stderr } = await runIn(
      {
        "xray.config.js":
          "import { outputs } from 'build-folders'\n" +
          "import { kinds } from '@/kinds.ts'\n" +
          "export default { exclude: outputs, extensions: kinds }\n",
        "tsconfig.json":
          '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }',
        "kinds.ts": "export const kinds: string[] = ['.jsx']\n",
        "node_modules/build-folders/package.json":
          '{ "type": "module", "exports": { ".": "./lib/main.js" } }',
        "node_modules/build-folders/lib/main.js":
          "export const outputs = ['made']\n",
        "src/a.jsx": "",
        "made/a.jsx": ""
      },
      ["--files-only"],
      signal
    )
    expect(stderr).toBe("")
    expect(JSON.parse(stdout)).toEqual(["src/a.jsx"])
    expect(status).toBe(0)
  })

  it("keeps what is in a .env file there out of its environment", async ({
    signal
  }) => {
    const { stdout } = await runIn(
      {
        ".env": "XRAY_TEST_EXCLUDED=src\n",
        "xray.config.js":
          "const { XRAY_TEST_EXCLUDED: folder } = process.env\n" +
          "export default { exclude: folder ? [folder] : [] }\n",
        "src/a.ts": ""
      },
      ["--files-only"],
      signal
    )
    expect(JSON.parse(stdout)).toEqual(["src/a.ts", "xray.config.js"])
  })

  it("gives its version", async ({ signal }) => {
    const { status, stdout } = await runIn({}, ["--version"], signal)
    expect(stdout).toBe(`${manifest.version}\n`)
    expect(status).toBe(0)
  })

  it.for([
    ["an unknown flag", ["--bogus"], "Unknown flag: --bogus\n"],
    [
      "a folder that is not there",
      ["gone"],
      /^Cannot scan directory: <project>\/gone\nENOENT: [^\n]*\n$/
    ],
    [
      "a query about a file that is not there",
      ["--file", "gone.js"],
      "No such file in the scan: gone.js\nPaths are read from <project>.\n"
    ]
  ])("exits 1 for %s, and says why", async ([, args, reason], { signal }) => {
    const { status, stdout, stderr } = await runIn({}, args, signal)
    expect(stderr).toEqual(
      reason instanceof RegExp ? expect.stringMatching(reason) : reason
    )
    expect(stdout).toBe("")
    expect(status).toBe(1)
  })
})
