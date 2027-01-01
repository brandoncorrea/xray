import { describe, expect, it } from "vitest"

import { scanProject } from "./helpers/scanning.js"

describe("scan on part of a project", () => {
  const warningFor = (folder, project) =>
    `xray: warning: only files in ${folder} are read. Files elsewhere in ${project} ` +
    "that import them, and their tests, are not listed. " +
    `To list them, scan ${project}.\n`

  function testScope(name, files, folder, project) {
    it(name, () => {
      const scanned = ["<project>", folder].filter(Boolean).join("/")
      const { warnings } = scanProject(files, { folder })
      expect(warnings).toEqual(project ? [warningFor(scanned, project)] : [])
    })
  }

  describe("warns", () => {
    testScope(
      "about a folder in a git repository",
      {
        ".git/HEAD": "",
        "package.json": "{}",
        "garden/package.json": "{}",
        "garden/a.js": ""
      },
      "garden",
      "<project>"
    )
    testScope(
      "about a folder in a git worktree, where .git is a file",
      { ".git": "gitdir: elsewhere", "garden/src/a.js": "" },
      "garden/src",
      "<project>"
    )
    testScope(
      "about a package of a workspace without git",
      {
        "package.json": '{ "workspaces": ["packages/*"] }',
        "packages/garden/package.json": "{}",
        "packages/garden/a.js": ""
      },
      "packages/garden",
      "<project>"
    )
    testScope(
      "about a package of a pnpm workspace without git",
      {
        "pnpm-workspace.yaml": "packages: [garden]\n",
        "garden/package.json": "{}",
        "garden/a.js": ""
      },
      "garden",
      "<project>"
    )
    testScope(
      "about the outermost of nested workspaces without git",
      {
        "package.json": '{ "workspaces": ["web"] }',
        "web/package.json": '{ "workspaces": ["a"] }',
        "web/a/b.js": ""
      },
      "web/a",
      "<project>"
    )
    testScope(
      "about a folder of a package without git",
      { "garden/package.json": "{}", "garden/src/a.js": "" },
      "garden/src",
      "<project>/garden"
    )
    testScope(
      "about a workspace in a git repository that holds more",
      {
        ".git/HEAD": "",
        "web/package.json": '{ "workspaces": ["a"] }',
        "web/a.js": ""
      },
      "web",
      "<project>"
    )
  })

  describe("says nothing", () => {
    testScope(
      "about the root of a git repository",
      { ".git/HEAD": "", "a.js": "" },
      ""
    )
    testScope(
      "about a git repository in another",
      { ".git/HEAD": "", "garden/.git/HEAD": "", "garden/a.js": "" },
      "garden"
    )
    testScope(
      "about the root of a workspace without git",
      { "package.json": '{ "workspaces": ["a"] }', "a.js": "" },
      ""
    )
    testScope(
      "about a package in a folder with another, without git or a workspace",
      { "package.json": "{}", "garden/package.json": "{}", "garden/a.js": "" },
      "garden"
    )
    testScope(
      "about a folder that belongs to nothing",
      { "garden/a.js": "" },
      "garden"
    )
  })

  describe("by include", () => {
    const files = { "src/a.js": "", "shared/b.js": "", "scripts/c.js": "" }
    const warning =
      "xray: warning: include leaves out all but src, shared. " +
      "Files elsewhere that import what is listed are not listed.\n"

    it("takes a folder as Windows writes it, on any system", () => {
      const nested = { ...files, "src/lib/d.js": "" }
      const include = [".\\src\\lib\\"]
      expect(
        Object.keys(scanProject(nested, { options: { include } }).index)
      ).toEqual(["src/lib/d.js"])
      expect(
        Object.keys(
          scanProject(nested, { options: { exclude: include } }).index
        )
      ).toEqual(["scripts/c.js", "shared/b.js", "src/a.js"])
    })

    it("leaves nothing out when it names the folder scanned", () => {
      const { index, warnings } = scanProject(files, {
        options: { include: ["src", "."] }
      })
      expect(Object.keys(index)).toEqual(Object.keys(files).sort())
      expect(warnings).toEqual([])
    })

    it("warns, whether a flag or the config sets it", () => {
      const include = ["src", "shared"]
      expect(scanProject(files, { options: { include } }).warnings).toEqual([
        warning
      ])
      expect(scanProject(files, { config: { include } }).warnings).toEqual([
        warning
      ])
    })
  })

  it("excludes a folder however the config writes it", () => {
    const files = { "src/a.js": "", "dist/a.js": "" }
    for (const folder of ["dist", "./dist/", "dist\\"]) {
      expect(
        Object.keys(scanProject(files, { config: { exclude: [folder] } }).index)
      ).toEqual(["src/a.js"])
    }
  })

  it("says nothing when only the paths of the files are wanted", () => {
    const { warnings } = scanProject(
      { ".git/HEAD": "", "src/a.js": "" },
      { folder: "src", options: { filesOnly: true, include: ["b"] } }
    )
    expect(warnings).toEqual([])
  })
})
