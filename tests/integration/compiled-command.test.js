import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterEach, describe, expect, it } from "vitest"

import { compareCommands } from "../../scripts/compareCommands.js"
import { foldersUpFrom } from "../../src/fileSystem.js"
import { COMMAND, SOURCE } from "../helpers/command.js"
import { setupFixture } from "../helpers/fixtures.js"

const [command] = COMMAND
const REPOSITORY = fileURLToPath(new URL("../..", import.meta.url))

describe("the compiled command", () => {
  let root

  afterEach(() => rmSync(root ?? "", { recursive: true, force: true }))

  it("is built where there is no node_modules, in its folder or above, for these tests", () => {
    const folders = foldersUpFrom(dirname(command))
    expect(
      folders.filter(folder => existsSync(join(folder, "node_modules")))
    ).toEqual([])
  })

  it("prints the same as the source, for xray itself", () => {
    const commands = { source: SOURCE, compiled: COMMAND }
    expect(
      compareCommands(commands, REPOSITORY, 1).map(({ problem }) => problem)
    ).toEqual([undefined, undefined])
  })

  it("does not run what the bunfig.toml of a project has Bun load first", () => {
    root = setupFixture({
      "bunfig.toml": "preload = ['./first.js']\n",
      "first.js": "console.log('loaded first')\n"
    })
    const { status, stdout } = spawnSync(command, ["--files-only"], {
      cwd: root,
      encoding: "utf8"
    })
    expect(stdout).toBe('["first.js"]\n')
    expect(status).toBe(0)
  })

  it("says what happened and what to do when what a config loads changes a built-in object", () => {
    root = setupFixture({
      "xray.config.js": "import './patch.js'\nexport default {}\n",
      "patch.js": "Array.prototype.push = () => 0\n"
    })
    const { status, stdout, stderr } = spawnSync(command, [], {
      cwd: root,
      encoding: "utf8"
    })
    expect(stderr).toContain(
      "Cannot assign to Array.prototype.push because built-in objects are read-only"
    )
    expect(stderr).toContain("Take the change out")
    expect(stderr).toMatch(/patch\.js:1:\d+/)
    expect(stdout).toBe("")
    expect(status).toBe(1)
  })

  it("loads a config that adds a method to a built-in object", () => {
    root = setupFixture({
      "xray.config.js":
        "Array.prototype.last = function () { return this[this.length - 1] }\n" +
        "export default { exclude: [['src', 'made'].last()] }\n",
      "src/a.js": "",
      "made/a.js": ""
    })
    const { status, stdout } = spawnSync(command, ["--files-only"], {
      cwd: root,
      encoding: "utf8"
    })
    expect(JSON.parse(stdout)).toEqual(["src/a.js", "xray.config.js"])
    expect(status).toBe(0)
  })
})
