import { mkdirSync, symlinkSync } from "node:fs"
import { dirname, join } from "node:path"

import { setupFixture } from "./fixtures.js"

const FILES = [
  "index.js",
  "index.ts",
  "index.d.ts",
  "index.json",
  "a.js",
  "a.ts",
  "a.d.ts",
  "a.mjs",
  "a.mts",
  "a.cjs",
  "a.cts",
  "a.jsx",
  "a.tsx",
  "a.json",
  "b.js",
  "b.ts",
  "b/index.ts",
  "b/index.js",
  "b/c.ts",
  "b/c.js",
  "src/index.ts",
  "src/a.ts",
  "src/a.tsx",
  "src/b/c.ts",
  "src/b/index.ts",
  "dist/index.js",
  "dist/a.js",
  "dist/a.d.ts",
  "lib/index.js",
  "internal/k.ts"
]
const TARGETS = [
  "./index.js",
  "./a.js",
  "./a.ts",
  "./a.mjs",
  "./a.cjs",
  "./*.js",
  "./*.ts",
  "./src/*.ts",
  "./src/*",
  "./*",
  "./dist/*.js",
  "./dist/index.js",
  "./dist/a.d.ts",
  "./b/index.js",
  "./src/index.ts",
  null,
  "./lib/index.js",
  "./gone.js",
  "./*/index.js"
]
const CONDITIONS = [
  "types",
  "import",
  "require",
  "node",
  "browser",
  "development",
  "custom",
  "default"
]
const EXPORT_KEYS = [
  ".",
  "./a",
  "./a.js",
  "./*",
  "./b/*",
  "./*.js",
  "./b",
  "./internal/*",
  "./src/*",
  "./a*"
]
const IMPORT_KEYS = ["#a", "#*", "#x/*", "#x/a*", "#p"]
const MAIN_FIELDS = ["main", "module", "types", "typings", "browser", "source"]
const MAIN_TARGETS = [
  "./index.js",
  "a.js",
  "./a",
  "b",
  "./src/index.ts",
  "dist/index.js",
  "./lib",
  "./gone.js",
  "./b/",
  "."
]
const ALIASES = {
  "@/*": "./*",
  "@plot/shed/*": "../shed/src/*",
  lib: "./b",
  "*": "./src/*"
}

// Where the imports are, and what they ask for
export const IMPORTERS = ["packages/app/main.mts", "packages/app/src/part.ts"]
export const SPECIFIERS = [
  "@plot/tools",
  "@plot/tools/a",
  "@plot/tools/a.js",
  "@plot/tools/b",
  "@plot/tools/b/c",
  "@plot/tools/b/c.js",
  "@plot/tools/internal/k",
  "@plot/tools/src/a",
  "@plot/tools/src/a.ts",
  "@plot/shed",
  "@plot/shed/a",
  "@plot/shed/b",
  "@plot/app",
  "@plot/app/a",
  "spades",
  "spades/a",
  "#a",
  "#b",
  "#x/a",
  "#x/b",
  "#x/ab",
  "#p",
  "@/a",
  "@/b",
  "@/b/c",
  "lib",
  "a",
  "b/c",
  "./a",
  "./a.js",
  "./a.jsx",
  "./a.mjs",
  "./a.cjs",
  "./a.json",
  "./a.ts",
  "./a.js?fresh",
  "./b",
  "./b/",
  "./b/c",
  "./b/c.js",
  ".",
  "./",
  "..",
  "../shed",
  "../shed/",
  "../tools/a",
  "../tools/b/index.js",
  "../tools/dist",
  "./src"
]

// Makes a workspace whose packages, configs and files are drawn at random,
// the same ones for the same seed. Gives its root.
export function setupLayout(seed) {
  const { chance, oneOf, someOf, shuffled } = createDraw(seed)
  const files = {
    "package.json": JSON.stringify({ workspaces: ["packages/*"] })
  }
  for (const name of ["tools", "shed", "app"]) {
    const folder = `packages/${name}`
    files[`${folder}/package.json`] = JSON.stringify(drawManifest(name))
    for (const file of someOf(FILES, 3)) {
      files[`${folder}/${file}`] = file.endsWith(".json") ? "{}" : "export {}"
    }
  }
  if (chance(2)) {
    files["packages/app/tsconfig.json"] = JSON.stringify(drawTsconfig())
  }
  const root = setupFixture({
    ...files,
    ...Object.fromEntries(IMPORTERS.map(it => [it, ""]))
  })
  for (const name of ["tools", "shed", "app"]) {
    link(root, `packages/${name}`, `node_modules/@plot/${name}`)
  }
  link(root, "packages/tools", "packages/app/node_modules/spades")
  return root

  function drawManifest(name) {
    return {
      name: `@plot/${name}`,
      type: oneOf(["module", "commonjs", undefined]),
      ...Object.fromEntries(
        someOf(MAIN_FIELDS, 3).map(it => [it, oneOf(MAIN_TARGETS)])
      ),
      ...(chance(2) ? { exports: drawExports() } : {}),
      imports: drawByKey(IMPORT_KEYS, () =>
        chance(4)
          ? oneOf(["@plot/tools", "@plot/shed/a", "node:fs"])
          : drawTarget()
      )
    }
  }

  function drawExports() {
    return chance(3)
      ? (drawTarget() ?? "./a.js")
      : drawByKey(EXPORT_KEYS, drawTarget)
  }

  function drawTarget(depth = 0) {
    if (depth > 2 || !chance(3)) return oneOf(TARGETS)
    return chance(3)
      ? [drawTarget(depth + 1), drawTarget(depth + 1)]
      : drawByKey(shuffled(CONDITIONS), () => drawTarget(depth + 1))
  }

  function drawByKey(keys, draw) {
    return Object.fromEntries(someOf(keys, 2).map(key => [key, draw()]))
  }

  function drawTsconfig() {
    const aliases = someOf(Object.entries(ALIASES), 2)
    return {
      compilerOptions: {
        ...(chance(2) ? { baseUrl: oneOf([".", "./src"]) } : {}),
        paths: Object.fromEntries(
          aliases.map(([name, path]) => [
            name,
            chance(2) ? [path, `./src/${path}`] : [path]
          ])
        )
      }
    }
  }
}

// Windows lets anyone make a junction, and only some users a link
function link(root, folder, path) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  symlinkSync(join(root, folder), join(root, path), "junction")
}

// Draws at random: one time in `odds`, one or some of a list, or its order
function createDraw(seed) {
  let state = seed
  const next = limit => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
    return (state >>> 8) % limit
  }
  const chance = odds => next(odds) === 0
  return {
    chance,
    oneOf: list => list[next(list.length)],
    someOf: (list, odds) => list.filter(() => chance(odds)),
    shuffled: list =>
      list
        .map(item => ({ item, rank: next(1000) }))
        .sort((a, b) => a.rank - b.rank)
        .map(({ item }) => item)
  }
}
