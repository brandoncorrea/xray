import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import { foldersUpFrom } from "../../src/fileSystem.js"
import { COMMAND } from "../helpers/command.js"
import { setupFixture } from "../helpers/fixtures.js"

const [command] = COMMAND

describe("the compiled command", () => {
  let root

  afterEach(() => rmSync(root ?? "", { recursive: true, force: true }))

  it("is built where there is no node_modules, in its folder or above, for these tests", () => {
    const folders = foldersUpFrom(dirname(command))
    expect(
      folders.filter(folder => existsSync(join(folder, "node_modules")))
    ).toEqual([])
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
})
