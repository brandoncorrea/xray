import { spawnSync } from "node:child_process"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { setupFixture } from "../helpers/fixtures.js"
import { ENVIRONMENT } from "../helpers/node.js"

const XRAY = fileURLToPath(new URL("../..", import.meta.url))

function bun(cwd, ...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd,
    env: ENVIRONMENT,
    encoding: "utf8"
  })
  return { status, stdout, stderr }
}

describe("xray, installed in a project by Bun", () => {
  let root

  beforeAll(() => {
    root = setupFixture({
      "package.json": '{ "name": "garden", "scripts": { "index": "xray" } }',
      ".env": "XRAY_TEST_EXCLUDED=src\n",
      "xray.config.js":
        "const { XRAY_TEST_EXCLUDED: folder } = process.env\n" +
        "console.error(process.versions.bun ? 'on Bun' : 'not on Bun')\n" +
        "export default { exclude: folder ? [folder] : [] }\n",
      "src/a.astro": "---\nimport './b'\n---\n",
      "src/b.ts": ""
    })
    const pack = join(root, "xray.tgz")
    const packed = bun(XRAY, "pm", "pack", "--filename", pack, "--quiet")
    expect(packed.status, packed.stderr).toBe(0)
    // A path from the project's root, which Bun takes on Windows too
    const added = bun(root, "add", "--dev", "./xray.tgz")
    expect(added.status, added.stderr).toBe(0)
  })

  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it.each([
    ["by its name", ["xray", "--dependents-of", "src/b.ts", "--files-only"]],
    [
      "by a script",
      [
        "run",
        "--silent",
        "index",
        "--dependents-of",
        "src/b.ts",
        "--files-only"
      ]
    ]
  ])(
    "runs on Bun %s, and keeps the project's .env file out of its environment",
    (_, args) => {
      const { status, stdout, stderr } = bun(root, ...args)
      expect(stderr).toContain("on Bun\n")
      expect(stderr).not.toContain("not on Bun")
      expect(JSON.parse(stdout)).toEqual(["src/a.astro"])
      expect(status).toBe(0)
    }
  )
})
