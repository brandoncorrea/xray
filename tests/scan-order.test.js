import { beforeEach, describe, expect, it, vi } from "vitest"

import { scanProject } from "./helpers/scanning.js"

// What the file system gives for a folder comes in an order of its own, which
// differs between systems, disks and runtimes
const listing = vi.hoisted(() => ({ inOrder: names => names }))

vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal()
  return {
    ...fs,
    readdirSync: (folder, options) => {
      if (folder.includes("locked")) throw new Error("no permission")
      return listing.inOrder(fs.readdirSync(folder, options))
    }
  }
})

const nameOf = entry => entry.name ?? entry
const alphabetical = entries =>
  entries.toSorted((a, b) => (nameOf(a) < nameOf(b) ? -1 : 1))

const ORDERS = [
  ["backwards", entries => alphabetical(entries).reverse()],
  [
    "from the middle on",
    entries => {
      const sorted = alphabetical(entries)
      const middle = Math.ceil(sorted.length / 2)
      return [...sorted.slice(middle), ...sorted.slice(0, middle)]
    }
  ],
  [
    "as people sort, by the language of the computer",
    entries =>
      entries.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b), "en"))
  ]
]

// A capital comes first in the order of the characters, and not in that of
// any language
const tsconfig = (outDir, rootDir) =>
  JSON.stringify({ compilerOptions: { outDir, rootDir } })

describe("scan, whatever order the file system gives", () => {
  beforeEach(() => {
    listing.inOrder = alphabetical
  })

  function testSameFor(what, files, expected) {
    it.each(ORDERS)(`gives ${what} the same: %s`, (_, inOrder) => {
      const usual = scanProject(files)
      expected(usual)
      listing.inOrder = inOrder
      expect(JSON.stringify(scanProject(files))).toBe(JSON.stringify(usual))
    })
  }

  testSameFor(
    "the files and their dependents",
    {
      "src/b.ts": "import './util'\n",
      "src/C.ts": "import './util'\n",
      "src/a.test.ts": "import './util'\n",
      "src/a/c.ts": "import '../util'\n",
      "src/é.ts": "import './util'\n",
      "src/util.ts": ""
    },
    ({ index }) => {
      expect(Object.keys(index)).toEqual([
        "src/C.ts",
        "src/a.test.ts",
        "src/a/c.ts",
        "src/b.ts",
        "src/util.ts",
        "src/é.ts"
      ])
      expect(index["src/util.ts"].dependents).toEqual([
        "src/C.ts",
        "src/a.test.ts",
        "src/a/c.ts",
        "src/b.ts",
        "src/é.ts"
      ])
    }
  )

  testSameFor(
    "the sources of a built file, each by a tsconfig of its own",
    {
      "package.json": JSON.stringify({ name: "garden" }),
      "app.ts": "import 'garden/made/rake.js'\n",
      "tsconfig.Old.json": tsconfig("made", "old"),
      "tsconfig.new.json": tsconfig("made", "new"),
      "old/rake.ts": "",
      "new/rake.ts": ""
    },
    ({ index }) =>
      expect(index["app.ts"].dependencies).toEqual([
        "old/rake.ts",
        "new/rake.ts"
      ])
  )

  testSameFor(
    "the files of two packages with one name",
    {
      "package.json": JSON.stringify({ workspaces: ["sheds/*"] }),
      "app.ts": "import 'shed'\n",
      "sheds/a/package.json": JSON.stringify({ name: "shed" }),
      "sheds/a/index.ts": "",
      "sheds/B/package.json": JSON.stringify({ name: "shed" }),
      "sheds/B/index.ts": ""
    },
    ({ index }) =>
      expect(index["app.ts"].dependencies).toEqual([
        "sheds/B/index.ts",
        "sheds/a/index.ts"
      ])
  )

  testSameFor(
    "the warnings",
    {
      "src/b.ts": "const = 1\n",
      "src/a.ts": "const = 1\n",
      "src/c.mdx": "",
      "src/a.vue": "",
      "src/b.svelte": "",
      "src/locked-B/b.ts": "",
      "src/locked-a/a.ts": ""
    },
    ({ warnings }) =>
      expect(warnings.join("")).toMatch(
        /locked-B.*\n.*locked-a.*\n.*a\.ts.*\n.*b\.ts.*\n.*\.mdx \(1\), \.svelte \(1\), \.vue \(1\)\n$/
      )
  )
})
