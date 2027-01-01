import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from "vitest"

import { main } from "../src/cli-core.js"
import output from "../src/output.js"

// Runs xray on any system as if the project were in C:\garden on Windows.
// node:path and node:url work as they do there, and node:fs turns the paths
// it is given into those of a temporary folder. As on Windows, it gives
// paths with \. The workspace has its packages in packages/T*, which finds
// packages/tools there.
const disk = vi.hoisted(() => ({ folder: undefined }))

vi.mock("node:path", async importOriginal => {
  const { win32 } = await importOriginal()
  return { ...win32, default: win32 }
})

vi.mock("node:url", async importOriginal => {
  const url = await importOriginal()
  return {
    ...url,
    fileURLToPath: it => url.fileURLToPath(it, { windows: true })
  }
})

vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal()
  const onDisk = path =>
    typeof path !== "string"
      ? path
      : /^c:[\\/]garden(?:[\\/]|$)/i.test(path)
        ? disk.folder + path.slice("C:\\garden".length).replaceAll("\\", "/")
        : `${disk.folder}/no such drive or folder`
  const onPath =
    name =>
    (path, ...others) =>
      fs[name](onDisk(path), ...others)
  return {
    ...fs,
    existsSync: onPath("existsSync"),
    readFileSync: onPath("readFileSync"),
    readdirSync: onPath("readdirSync"),
    statSync: onPath("statSync"),
    realpathSync: {
      native: path => {
        const real = fs.realpathSync.native(onDisk(path))
        const root = fs.realpathSync.native(disk.folder)
        return `C:\\garden${real.slice(root.length).replaceAll("/", "\\")}`
      }
    }
  }
})

const FILES = {
  "package.json":
    '{ "name": "garden", "workspaces": ["packages/T*", "sheds/**"] }',
  "packages/tools/package.json":
    '{ "name": "@garden/tools", "exports": { "./*": "./src/*.ts" } }',
  "packages/tools/src/spade.ts": "export const spade = 1\n",
  "packages/tools/src/hoe.ts":
    "import './..\\\\..\\\\..\\\\src\\\\lib\\\\hoe.ts'\n",
  "packages/tools/test/spade.test.ts": "",
  // To \ or to /, which of these two folders comes first differs
  "sheds/a/b/package.json": '{ "name": "@garden/shed" }',
  "sheds/a/b/index.ts": "",
  "sheds/a0/package.json": '{ "name": "@garden/shed" }',
  "sheds/a0/index.ts": "",
  "sheds/door.ts": "import '@garden/shed'\n",
  "src/main.ts": [
    "import '@garden/tools/spade'",
    "import './lib/rake'",
    "import '.\\\\lib\\\\hoe.js'",
    "import 'C:/garden/src/lib/fork.ts'",
    "import 'file:///C:/garden/src/lib/shovel.ts'",
    "import 'D:/elsewhere/barrow.ts'"
  ].join("\n"),
  "src/lib/rake.ts": "",
  "src/lib/hoe.ts": "",
  "src/lib/fork.ts": "",
  "src/lib/shovel.ts": "",
  "src/lib/broken.ts": "const = 1\n",
  "tests/lib/rake.test.ts": ""
}

describe("xray on Windows", () => {
  let removeDisk, spy, written

  beforeAll(async () => {
    const fs = await vi.importActual("node:fs")
    const { join, dirname } = await vi.importActual("node:path")
    const { tmpdir } = await vi.importActual("node:os")
    disk.folder = fs.mkdtempSync(join(tmpdir(), "xray-test-"))
    for (const [file, content] of Object.entries(FILES)) {
      const path = join(disk.folder, file)
      fs.mkdirSync(dirname(path), { recursive: true })
      fs.writeFileSync(path, content)
    }
    removeDisk = () => fs.rmSync(disk.folder, { recursive: true, force: true })
  })

  afterAll(() => {
    removeDisk()
  })

  beforeEach(() => {
    spy = vi.spyOn(output, "error")
  })

  afterEach(() => {
    spy.mockRestore()
  })

  async function ask(...args) {
    const write = json => {
      written = JSON.parse(json)
    }
    const status = await main(args, { write })
    return { status, written, printed: spy.mock.calls.flat().join("") }
  }

  it("gives every path with /", async () => {
    const { written: index } = await ask("C:\\garden")
    expect(Object.keys(index)).toEqual([
      "packages/tools/src/hoe.ts",
      "packages/tools/src/spade.ts",
      "packages/tools/test/spade.test.ts",
      "sheds/a/b/index.ts",
      "sheds/a0/index.ts",
      "sheds/door.ts",
      "src/lib/broken.ts",
      "src/lib/fork.ts",
      "src/lib/hoe.ts",
      "src/lib/rake.ts",
      "src/lib/shovel.ts",
      "src/main.ts",
      "tests/lib/rake.test.ts"
    ])
    expect(index["src/main.ts"].dependencies).toEqual([
      "packages/tools/src/spade.ts",
      "src/lib/rake.ts",
      "src/lib/hoe.ts",
      "src/lib/fork.ts",
      "src/lib/shovel.ts"
    ])
    expect(index["packages/tools/src/spade.ts"].tests).toEqual([
      "packages/tools/test/spade.test.ts"
    ])
    expect(index["src/lib/rake.ts"].tests).toEqual(["tests/lib/rake.test.ts"])
  })

  it("lists the files of two packages with one name in the order they have elsewhere", async () => {
    const { written: index } = await ask("C:\\garden")
    expect(index["sheds/door.ts"].dependencies).toEqual([
      "sheds/a/b/index.ts",
      "sheds/a0/index.ts"
    ])
  })

  it("warns with / in the paths, and says that another drive has no such file", async () => {
    const { printed } = await ask("C:\\garden")
    expect(printed).toBe(
      [
        "xray: warning: failed to parse C:/garden/src/lib/broken.ts: ",
        "Unexpected token (1:6)\n",
        "xray: warning: some imports name no file that xray can find, so ",
        "dependencies, dependents and tests may be short: ",
        "D:/elsewhere/barrow.ts in src/main.ts\n"
      ].join("")
    )
  })

  for (const path of [
    "src/lib/rake.ts",
    "src\\lib\\rake.ts",
    ".\\src\\lib/rake.ts",
    "C:\\garden\\src\\lib\\rake.ts",
    "C:/garden/src/lib/rake.ts",
    "c:\\garden\\src\\lib\\rake.ts"
  ]) {
    it(`takes ${path} for src/lib/rake.ts`, async () => {
      const { status, written: dependents } = await ask(
        "C:\\garden",
        "--dependents-of",
        path,
        "--files-only"
      )
      expect(status).toBe(0)
      expect(dependents).toEqual(["src/main.ts"])
    })
  }

  for (const folder of [
    "src\\lib",
    ".\\src\\lib\\",
    "C:\\garden\\src\\lib",
    "src/lib/"
  ]) {
    it(`takes ${folder} for src/lib in --include`, async () => {
      const { written: files, printed } = await ask(
        "C:\\garden",
        "--include",
        folder
      )
      expect(Object.keys(files)).toContain("src/lib/rake.ts")
      expect(Object.keys(files)).not.toContain("src/main.ts")
      expect(printed).toContain("include leaves out all but src/lib.")
    })
    it(`takes ${folder} for src/lib in --exclude`, async () => {
      const { written: files } = await ask("C:\\garden", "--exclude", folder)
      expect(Object.keys(files)).toContain("src/main.ts")
      expect(Object.keys(files)).not.toContain("src/lib/rake.ts")
    })
  }

  it("fails for a file on another drive", async () => {
    const { status, printed } = await ask(
      "C:\\garden",
      "--file",
      "D:\\garden\\src\\main.ts"
    )
    expect(status).toBe(1)
    expect(printed).toContain(
      "No such file in the scan: D:\\garden\\src\\main.ts\n" +
        "Paths are read from C:/garden.\n"
    )
  })

  it("leaves out a file that \\ leads to outside the folder scanned", async () => {
    const { written: index, printed } = await ask("C:\\garden\\packages\\tools")
    expect(index["src/hoe.ts"].dependencies).toEqual([])
    expect(printed).toContain(
      "files outside the folder scanned, which dependencies " +
        "leaves out: ./..\\..\\..\\src\\lib\\hoe.ts in src/hoe.ts\n"
    )
  })

  it("names the project around the folder with /", async () => {
    const { printed } = await ask("C:\\garden\\packages\\tools")
    expect(printed).toContain(
      "only files in C:/garden/packages/tools are read."
    )
    expect(printed).toContain("To list them, scan C:/garden.\n")
  })
})
