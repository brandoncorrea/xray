import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import { basename, join, relative, sep } from "node:path"

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { createFolderFinder } from "../src/folderPatterns.js"
import { shownPath } from "../src/shownPath.js"
import { setupFixture } from "./helpers/fixtures.js"

const FOLDERS = [
  "shop/apps/web/src",
  "shop/apps/api",
  "shop/libs/tools/web",
  "shop/libs/.old/web",
  "shop/libs/node_modules/web",
  "shop/.config/web",
  "yard/node_modules/web"
]

describe("createFolderFinder", () => {
  let top, root

  beforeAll(() => {
    top = setupFixture({ "shop/file.js": "" })
    root = join(top, "shop")
    for (const folder of FOLDERS) {
      mkdirSync(join(top, folder), { recursive: true })
    }
    symlinkSync(join(root, "libs"), join(root, "apps/link"), "junction")
  })

  afterAll(() => rmSync(top, { recursive: true, force: true }))

  function foldersFor(...patterns) {
    return [...createFolderFinder(root)(patterns).values()]
      .map(folder => shownPath(relative(root, folder)) || ".")
      .sort()
  }

  it.each([
    ["apps", ["apps"]],
    ["apps/web", ["apps/web"]],
    ["file.js", []],
    ["missing", []],
    ["*", ["apps", "libs"]],
    ["*/*", ["apps/api", "apps/web", "libs/tools"]],
    ["*/@(web|tools)", ["apps/web", "libs/tools"]],
    ["*/!(web)", ["apps/api", "libs/tools"]],
    ["apps/**", ["apps", "apps/api", "apps/web", "apps/web/src"]],
    [
      "**",
      [
        ".",
        "apps",
        "apps/api",
        "apps/web",
        "apps/web/src",
        "libs",
        "libs/tools",
        "libs/tools/web"
      ]
    ],
    ["**/web", ["apps/web", "libs/tools/web"]],
    ["**/**/web/**", ["apps/web", "apps/web/src", "libs/tools/web"]],
    ["**/*b/**/src", ["apps/web/src"]]
  ])("finds the folders for %s", (pattern, folders) => {
    expect(foldersFor(pattern)).toEqual(folders)
  })

  it.each([
    ["", ["."]],
    [".", ["."]],
    ["./apps//web/", ["apps/web"]],
    ["..", [".."]],
    ["../yard", ["../yard"]],
    ["../*", [".", "../yard"]],
    ["apps/../libs", ["libs"]],
    ["missing/../libs", ["libs"]],
    ["apps/./../libs", ["libs"]],
    ["apps//../libs", ["libs"]],
    ["apps/web/../../libs", ["libs"]],
    ["*/../libs", ["libs"]],
    ["apps/web/**/..", ["apps", "apps/web"]],
    ["**/../yard", ["../yard"]],
    ["missing/**/../libs", []]
  ])("goes the way of %s", (pattern, folders) => {
    expect(foldersFor(pattern)).toEqual(folders)
  })

  it("goes up more than one folder", () => {
    expect(foldersFor(`../../${basename(top)}/yard`)).toEqual(["../yard"])
  })

  it("finds what any of the patterns stands for", () => {
    expect(
      foldersFor("apps/web", "apps/a*", "libs/tools/..", "apps/web/src")
    ).toEqual(["apps/api", "apps/web", "apps/web/src", "libs"])
    expect(foldersFor()).toEqual([])
  })

  it("finds it as well where several begin alike", () => {
    expect(foldersFor("**/api", "**/tools", "../yard", "../shop")).toEqual([
      ".",
      "../yard",
      "apps/api",
      "libs/tools"
    ])
  })

  it("leaves it to the disk whether a name in capitals is the same", () => {
    expect(foldersFor("APPS/web").length).toBe(
      existsSync(join(root, "APPS")) ? 1 : 0
    )
  })

  it.each([
    [".config/web", [".config/web"]],
    [".*/*", [".config/web"]],
    ["libs/.old/**", ["libs/.old", "libs/.old/web"]],
    ["**/.old/*", ["libs/.old/web"]]
  ])(
    "finds hidden folders only when asked for them, as by %s",
    (pattern, folders) => {
      expect(foldersFor(pattern)).toEqual(folders)
    }
  )

  it.each([
    "libs/node_modules",
    "libs/node_modules/*",
    "*/node_modules/web",
    "**/node_modules/**",
    "../yard/*",
    "../yard/**/web"
  ])("finds nothing in node_modules by %s", pattern => {
    expect(foldersFor(pattern).filter(it => it !== "../yard")).toEqual([])
  })

  it.each([
    ["apps/link", ["apps/link"]],
    ["apps/link/*", ["apps/link/tools"]],
    ["**/link/tools", ["apps/link/tools"]],
    ["apps/l*", []]
  ])("goes through a link only by its name, as in %s", (pattern, folders) => {
    expect(foldersFor(pattern)).toEqual(folders)
  })

  it("gives the shortest way to a folder that several ways lead to", () => {
    const woods = setupFixture({})
    try {
      mkdirSync(join(woods, "a"))
      mkdirSync(join(woods, "b/c"), { recursive: true })
      symlinkSync(join(woods, "b/c"), join(woods, "a/link"), "junction")
      symlinkSync(join(woods, "b"), join(woods, "b/link"), "junction")
      const found = [...createFolderFinder(woods)(["*/link/**"]).values()]
      expect(found.map(folder => shownPath(relative(woods, folder)))).toEqual([
        "a/link",
        "b/link"
      ])
      for (const patterns of [
        ["a/link", "b/link/c"],
        ["b/link/c", "a/link"]
      ]) {
        expect([...createFolderFinder(woods)(patterns).values()]).toEqual([
          join(woods, "a/link")
        ])
      }
    } finally {
      rmSync(woods, { recursive: true, force: true })
    }
  })

  // Windows does as macOS here, but it is known by its \ and not by its name
  it.runIf(sep === "/").each([
    ["darwin", { "w*": ["Web"], "**/W*": ["Web"] }],
    ["linux", { "w*": [], "**/W*": ["Node_Modules/Web", "Web"] }]
  ])("goes by the case of names as %s does", async (system, foldersOf) => {
    const { platform } = process
    const woods = setupFixture({})
    mkdirSync(join(woods, "Web"))
    mkdirSync(join(woods, "Node_Modules/Web"), { recursive: true })
    vi.resetModules()
    Object.defineProperty(process, "platform", { value: system })
    try {
      const { createFolderFinder } = await import("../src/folderPatterns.js")
      for (const [pattern, folders] of Object.entries(foldersOf)) {
        const found = [...createFolderFinder(woods)([pattern]).values()]
        expect(found.map(folder => relative(woods, folder)).sort()).toEqual(
          folders
        )
      }
    } finally {
      Object.defineProperty(process, "platform", { value: platform })
      rmSync(woods, { recursive: true, force: true })
    }
  })

  // With each way there by itself, these would be 4 to the 8th power
  it("goes on from a folder once, however many links lead to it", () => {
    const woods = setupFixture({})
    try {
      for (const name of ["oak", "elm", "ash", "yew"]) {
        mkdirSync(join(woods, name))
        symlinkSync(woods, join(woods, name, "home"), "junction")
      }
      const found = createFolderFinder(woods)([`${"*/home/".repeat(8)}elm`])
      expect(found.size).toBe(1)
    } finally {
      rmSync(woods, { recursive: true, force: true })
    }
  })
})
