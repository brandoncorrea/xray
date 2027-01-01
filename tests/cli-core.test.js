import { readFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { Writable } from "node:stream"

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

import { main, run } from "../src/cli-core.js"
import output from "../src/output.js"
import { shownPath } from "../src/shownPath.js"
import { setupFixture } from "./helpers/fixtures.js"

function captureOutput() {
  const chunks = []
  let writtenPath
  return {
    write(json, outputPath) {
      chunks.push(json)
      writtenPath = outputPath
    },
    output: () => chunks.join(""),
    path: () => writtenPath
  }
}

// Notes in `touched` the name of each stream that is fetched from it
function fakeProcess(...args) {
  const streams = { stdout: discardingStream(), stderr: discardingStream() }
  const touched = new Set()
  return {
    argv: ["node", ...args],
    get stdout() {
      touched.add("stdout")
      return streams.stdout
    },
    get stderr() {
      touched.add("stderr")
      return streams.stderr
    },
    touched,
    exit: vi.fn()
  }
}

function discardingStream() {
  return new Writable({ write: (chunk, encoding, done) => done() })
}

// A stream that holds its first write until release is called
function holdingStream() {
  let release
  const stream = new Writable({
    write(chunk, encoding, done) {
      if (release) done()
      else release = done
    }
  })
  return { stream, release: () => release() }
}

// As a preload may: process.stdout becomes a plain value holding the stream
function holdingAsValue(proc, stream) {
  Object.defineProperty(proc, "stdout", {
    value: stream,
    writable: true,
    configurable: true,
    enumerable: true
  })
  return proc
}

function rmdir(root) {
  if (root) rmSync(root, { recursive: true, force: true })
}

describe("CLI Core", () => {
  let cap
  beforeEach(() => {
    cap = captureOutput()
  })

  describe("run", () => {
    let spy
    beforeEach(() => {
      spy = vi.spyOn(output, "log")
    })

    afterEach(() => {
      spy.mockRestore()
    })

    it("passes argv.slice(2) to main and exits with the result", async () => {
      const proc = fakeProcess("cli.js", "--help")
      await run(proc)
      expect(spy.mock.calls[0][0]).toContain("Usage: xray")
      expect(proc.exit).toHaveBeenCalledWith(0)
    })

    it("strips first two argv elements before passing to main", async () => {
      const proc = fakeProcess("--bogus", "--help")
      await run(proc)
      expect(proc.exit).toHaveBeenCalledWith(0)
    })

    it("exits 0 after a successful scan", async () => {
      const root = setupFixture({
        "src/app.js": "export const x = 1\n",
        "xray.config.js": "export default {}\n"
      })
      const proc = fakeProcess("cli.js", root, "--compact")
      try {
        await run(proc)
        expect(proc.exit).toHaveBeenCalledWith(0)
      } finally {
        rmdir(root)
      }
    })

    it("exits 1 when the arguments are bad", async () => {
      const proc = fakeProcess("cli.js", "--bogus")
      await run(proc)
      expect(proc.exit).toHaveBeenCalledWith(1)
    })

    it("lets a write that fails on stdout lose its output without raising", async () => {
      const proc = fakeProcess("cli.js", "--version")
      const ioError = Object.assign(new Error("write EIO"), { code: "EIO" })
      await run(proc)
      expect(() => proc.stdout.emit("error", ioError)).not.toThrow()
    })

    describe("with the index going to a file", () => {
      let root

      beforeAll(() => {
        root = setupFixture({ "src/app.js": "export const x = 1\n" })
      })

      afterAll(() => {
        rmdir(root)
      })

      function indexToFile() {
        return fakeProcess("cli.js", root, "-o", join(root, "index.json"))
      }

      // Creating a stream on a terminal that has gone can block for ever
      it("touches neither stream when nothing else fetches them", async () => {
        const proc = indexToFile()
        await run(proc)
        expect([...proc.touched]).toEqual([])
        expect(proc.exit).toHaveBeenCalledWith(0)
      })

      // xray.config.js may fetch either stream and write to it while main runs
      it.for(["stdout", "stderr"])(
        "listens on %s from the moment anything fetches it, and touches nothing else",
        async name => {
          const proc = indexToFile()
          const running = run(proc)
          const ioError = Object.assign(new Error("write EIO"), { code: "EIO" })
          expect(() => proc[name].emit("error", ioError)).not.toThrow()
          await running
          expect([...proc.touched]).toEqual([name])
          expect(proc.exit).toHaveBeenCalledWith(0)
        }
      )

      // A config sees and may redefine either property, as under 0.1.0
      it.for(["stdout", "stderr"])(
        "leaves %s enumerable and configurable, with no setter",
        async name => {
          const proc = indexToFile()
          const running = run(proc)
          expect(Object.getOwnPropertyDescriptor(proc, name)).toMatchObject({
            enumerable: true,
            configurable: true,
            set: undefined
          })
          await running
        }
      )
    })

    // Code that runs before xray, such as a --require or --import preload,
    // may have redefined either stream before run begins
    describe("with a stream redefined before it starts", () => {
      it("listens at once on a stream held as a plain value", async () => {
        const stream = discardingStream()
        const proc = holdingAsValue(fakeProcess("cli.js", "--version"), stream)
        const running = run(proc)
        const ioError = Object.assign(new Error("write EIO"), { code: "EIO" })
        expect(() => stream.emit("error", ioError)).not.toThrow()
        await running
        expect(proc.exit).toHaveBeenCalledWith(0)
      })

      it("waits for a stream held as a plain value to flush", async () => {
        const { stream, release } = holdingStream()
        stream.write("preload: loaded\n")
        const proc = holdingAsValue(fakeProcess("cli.js", "--version"), stream)
        const running = run(proc)
        await new Promise(resolve => setImmediate(resolve))
        expect(proc.exit).not.toHaveBeenCalled()
        release()
        await running
        expect(proc.exit).toHaveBeenCalledWith(0)
      })

      it("writes nothing more to it while it waits", async () => {
        const chunks = []
        const stream = new Writable({
          write(chunk, encoding, done) {
            chunks.push(chunk)
            done()
          }
        })
        await run(holdingAsValue(fakeProcess("cli.js", "--version"), stream))
        expect(chunks.join("")).toBe("")
      })

      // Its getter cannot be wrapped, and fetching it would create the stream
      it("leaves alone a stream whose property cannot be redefined", async () => {
        const proc = fakeProcess("cli.js", "--version")
        Object.defineProperty(proc, "stdout", { configurable: false })
        await run(proc)
        expect([...proc.touched]).toEqual([])
        expect(proc.exit).toHaveBeenCalledWith(0)
      })

      // It has write and on, but its write never calls back
      const notAStream = {
        write() {
          return true
        },
        on() {
          return this
        }
      }
      it.for([
        ["is missing", proc => delete proc.stdout, undefined],
        [
          "holds something that looks like a stream but is not one",
          proc => holdingAsValue(proc, notAStream),
          notAStream
        ]
      ])("leaves stdout as it is when it %s", async ([, redefine, left]) => {
        const proc = fakeProcess("cli.js", "--version")
        redefine(proc)
        await run(proc)
        expect(proc.stdout).toBe(left)
        expect(proc.exit).toHaveBeenCalledWith(0)
      })
    })
  })

  describe("main", () => {
    it("prints help and returns 0", async () => {
      const code = await main(["--help"], cap)
      expect(code).toBe(0)
      expect(cap.output()).toContain("Usage: xray")
    })

    it("prints version and returns 0", async () => {
      const code = await main(["--version"], cap)
      expect(code).toBe(0)
      expect(cap.output().trim()).toMatch(/^\d+\.\d+\.\d+$/)
    })

    it("help includes --exclude", async () => {
      await main(["--help"], cap)
      expect(cap.output()).toContain("--exclude")
    })

    it("defaults to scanning current directory when no dir argument given", async () => {
      const root = setupFixture({
        "src/hello.js": "export function hello() {}\n"
      })
      const origCwd = process.cwd()
      try {
        process.chdir(root)
        await main(["--compact"], cap)
        const index = JSON.parse(cap.output())
        expect(Object.keys(index)).toEqual(["src/hello.js"])
      } finally {
        process.chdir(origCwd)
        rmdir(root)
      }
    })

    describe("with fixture directory", () => {
      let root

      beforeAll(() => {
        root = setupFixture({
          "src/math.js": [
            "export function add(a, b) { return a + b }",
            "export function subtract(a, b) { return a - b }"
          ].join("\n"),
          "src/calc.js": [
            "import { add } from './math.js'",
            "export function double(x) { return add(x, x) }"
          ].join("\n"),
          "src/main.js": [
            "import { double } from './calc.js'",
            "import { subtract } from './math.js'",
            "export function run() { return double(subtract(10, 3)) }"
          ].join("\n"),
          "tests/math.test.js": "// test for math\n",
          "xray.config.js": "export default {}\n"
        })
      })

      afterAll(() => {
        rmdir(root)
      })

      it("full scan outputs JSON", async () => {
        await main([root, "--compact"], cap)
        const index = JSON.parse(cap.output())
        expect(Object.keys(index).sort()).toEqual([
          "src/calc.js",
          "src/main.js",
          "src/math.js",
          "tests/math.test.js",
          "xray.config.js"
        ])
        expect(index["src/math.js"].exports).toEqual(["add", "subtract"])
      })

      it("--output passes output path to writer", async () => {
        await main([root, "--output", "out.json"], cap)
        expect(cap.path()).toBe("out.json")
        const index = JSON.parse(cap.output())
        expect(index["src/math.js"].exports).toEqual(["add", "subtract"])
      })

      it("-o passes output path to writer", async () => {
        await main([root, "-o", "out.json"], cap)
        expect(cap.path()).toBe("out.json")
        const index = JSON.parse(cap.output())
        expect(Object.keys(index)).toContain("src/calc.js")
      })

      it("--file shows detail for a single file", async () => {
        await main([root, "--file", "src/math.js", "--compact"], cap)
        const result = JSON.parse(cap.output())
        expect(Object.keys(result)).toEqual(["src/math.js"])
        expect(result["src/math.js"].exports).toEqual(["add", "subtract"])
        expect(result["src/math.js"].lines).toBe(2)
      })

      it("--dependents-of lists files that import the target", async () => {
        await main([root, "--dependents-of", "src/math.js", "--compact"], cap)
        const result = JSON.parse(cap.output())
        expect(Object.keys(result).sort()).toEqual([
          "src/calc.js",
          "src/main.js"
        ])
      })

      it("--dependents-of for leaf file outputs empty object", async () => {
        await main([root, "--dependents-of", "src/main.js", "--compact"], cap)
        expect(JSON.parse(cap.output())).toEqual({})
      })

      it("--dependents-of --transitive returns full transitive closure", async () => {
        await main(
          [root, "--dependents-of", "src/math.js", "--transitive", "--compact"],
          cap
        )
        const result = JSON.parse(cap.output())
        expect(Object.keys(result).sort()).toEqual([
          "src/calc.js",
          "src/main.js"
        ])
      })

      it("--dependents-of --transitive walks multi-hop chains", async () => {
        const chainRoot = setupFixture({
          "a.js": "export const a = 1\n",
          "b.js": "import { a } from './a.js'\nexport const b = a\n",
          "c.js": "import { b } from './b.js'\nexport const c = b\n"
        })
        try {
          await main(
            [chainRoot, "--dependents-of", "a.js", "--transitive", "--compact"],
            cap
          )
          const result = JSON.parse(cap.output())
          expect(Object.keys(result).sort()).toEqual(["b.js", "c.js"])
        } finally {
          rmdir(chainRoot)
        }
      })

      it("--files-only combined with --dependents-of --transitive lists paths", async () => {
        await main(
          [
            root,
            "--files-only",
            "--dependents-of",
            "src/math.js",
            "--transitive",
            "--compact"
          ],
          cap
        )
        const result = JSON.parse(cap.output())
        expect(result).toEqual(["src/calc.js", "src/main.js"])
      })

      it("--dependencies-of lists modules imported by the target", async () => {
        await main([root, "--dependencies-of", "src/main.js", "--compact"], cap)
        const result = JSON.parse(cap.output())
        expect(Object.keys(result)).toEqual(["src/main.js"])
        expect(result["src/main.js"].dependencies.sort()).toEqual([
          "src/calc.js",
          "src/math.js"
        ])
      })

      it("--dependencies-of for file with no deps returns entry with empty dependencies", async () => {
        await main([root, "--dependencies-of", "src/math.js", "--compact"], cap)
        const result = JSON.parse(cap.output())
        expect(result["src/math.js"].dependencies).toEqual([])
        expect(result["src/math.js"].exports).toEqual(["add", "subtract"])
      })

      it("defaults to pretty-printed JSON when stdout is a TTY", async () => {
        const origIsTTY = process.stdout.isTTY
        try {
          process.stdout.isTTY = true
          await main([root], cap)
          const lines = cap.output().trim().split("\n")
          expect(lines.length).toBeGreaterThan(1)
          expect(cap.output()).toContain("  ")
          JSON.parse(cap.output())
        } finally {
          process.stdout.isTTY = origIsTTY
        }
      })

      it("defaults to compact JSON when stdout is not a TTY", async () => {
        const origIsTTY = process.stdout.isTTY
        try {
          process.stdout.isTTY = undefined
          await main([root], cap)
          expect(cap.output().trim().split("\n")).toHaveLength(1)
          JSON.parse(cap.output())
        } finally {
          process.stdout.isTTY = origIsTTY
        }
      })

      it("--compact outputs single-line JSON", async () => {
        await main([root, "--compact"], cap)
        expect(cap.output().trim().split("\n")).toHaveLength(1)
        JSON.parse(cap.output())
      })

      it("--pretty outputs 2-space indented JSON", async () => {
        await main([root, "--pretty"], cap)
        const lines = cap.output().trim().split("\n")
        expect(lines.length).toBeGreaterThan(1)
        const indentedLine = lines.find(l => l.startsWith(" "))
        expect(indentedLine).toMatch(/^ {2}\S/)
        JSON.parse(cap.output())
      })

      it("-o defaults to pretty-printed JSON", async () => {
        await main([root, "-o", "out.json"], cap)
        const lines = cap.output().trim().split("\n")
        expect(lines.length).toBeGreaterThan(1)
        JSON.parse(cap.output())
      })

      it("--compact with -o writes compact JSON", async () => {
        await main([root, "-o", "out.json", "--compact"], cap)
        expect(cap.output().trim().split("\n")).toHaveLength(1)
        JSON.parse(cap.output())
      })

      it("--pretty with -o writes pretty JSON", async () => {
        await main([root, "-o", "out.json", "--pretty"], cap)
        expect(cap.output().trim().split("\n").length).toBeGreaterThan(1)
        JSON.parse(cap.output())
      })

      it("--files-only outputs sorted file paths as a JSON array", async () => {
        await main([root, "--files-only", "--compact"], cap)
        const result = JSON.parse(cap.output())
        expect(result).toEqual([
          "src/calc.js",
          "src/main.js",
          "src/math.js",
          "tests/math.test.js",
          "xray.config.js"
        ])
      })

      it("--files-only combined with --dependents-of filters then lists paths", async () => {
        await main(
          [root, "--files-only", "--dependents-of", "src/math.js", "--compact"],
          cap
        )
        const result = JSON.parse(cap.output())
        expect(result).toEqual(["src/calc.js", "src/main.js"])
      })

      it("--tests-for returns test files for target and its transitive dependents", async () => {
        await main([root, "--tests-for", "src/math.js", "--compact"], cap)
        const result = JSON.parse(cap.output())
        expect(result).toEqual(["tests/math.test.js"])
      })

      it("--tests-for for leaf file with no tests returns empty array", async () => {
        await main([root, "--tests-for", "src/main.js", "--compact"], cap)
        const result = JSON.parse(cap.output())
        expect(result).toEqual([])
      })

      describe("errors", () => {
        let spy

        beforeEach(() => {
          spy = vi.spyOn(output, "error")
        })

        afterEach(() => {
          spy.mockRestore()
        })

        const printed = () => spy.mock.calls.flat().join("")

        it("rejects unknown flag with singular error", async () => {
          const code = await main([root, "--bogus", "--compact"], cap)
          expect(code).toBe(1)
          expect(spy.mock.calls[0][0]).toMatch(/^Unknown flag:/)
        })

        it("rejects multiple unknown flags with plural error", async () => {
          const code = await main([root, "--bogus", "--nope"], cap)
          expect(code).toBe(1)
          const msg = spy.mock.calls[0][0]
          expect(msg).toMatch(/^Unknown flags: --bogus, --nope/)
        })

        it("rejects conflicting query flags", async () => {
          const code = await main(
            [root, "--file", "src/math.js", "--dependents-of", "src/math.js"],
            cap
          )
          expect(code).toBe(1)
          expect(spy.mock.calls[0][0]).toMatch(
            /Conflicting query flags: --file, --dependents-of\./
          )
        })

        it("rejects three conflicting query flags", async () => {
          const code = await main(
            [root, "--file", "a", "--dependents-of", "b", "--tests-for", "c"],
            cap
          )
          expect(code).toBe(1)
          expect(spy.mock.calls[0][0]).toMatch(
            /--file, --dependents-of, --tests-for/
          )
        })

        it("returns error for nonexistent scan directory, and says why on the next line", async () => {
          // as main resolves it: on Windows, with a drive letter
          const directory = resolve("/nonexistent/path")
          const code = await main(["/nonexistent/path", "--compact"], cap)
          expect(code).toBe(1)
          expect(printed()).toBe(
            [
              `Cannot scan directory: ${shownPath(directory)}\n`,
              `ENOENT: no such file or directory, scandir '${directory}'\n`
            ].join("")
          )
        })

        it("returns error, and says why, when the index cannot be written", async () => {
          const write = () => {
            throw new Error("ENOSPC: no space left on device, write")
          }
          const code = await main([root, "-o", "out.json"], { write })
          expect(code).toBe(1)
          expect(printed()).toBe("ENOSPC: no space left on device, write\n")
        })

        // The failing isTTY check stands for any bug in preparing the index,
        // such as in sorting or serialising it
        it("lets an error in preparing the index escape, for Node to report in full", async () => {
          const isTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY")
          Object.defineProperty(process.stdout, "isTTY", {
            get() {
              throw new TypeError("isTTY failed")
            },
            configurable: true
          })
          try {
            await expect(main([root], cap)).rejects.toThrow(TypeError)
            expect(printed()).toBe("")
          } finally {
            if (isTTY) Object.defineProperty(process.stdout, "isTTY", isTTY)
            else delete process.stdout.isTTY
          }
        })

        it("returns error when flag is missing its value", async () => {
          const code = await main(["--output"], cap)
          expect(code).toBe(1)
          expect(spy.mock.calls[0][0]).toContain("--output requires a value")
        })
      })
    })

    describe("defaultWrite (no write option)", () => {
      let spy
      beforeEach(() => {
        spy = vi.spyOn(output, "log").mockImplementation(() => true)
      })
      afterEach(() => {
        spy.mockRestore()
      })

      it("writes to stdout when no output path given", async () => {
        await main(["--help"])
        expect(spy).toHaveBeenCalled()
        expect(spy.mock.calls[0][0]).toContain("Usage: xray")
      })

      it("writes to file when output path given", async () => {
        const root = setupFixture({
          "src/a.js": "export const x = 1\n"
        })
        const outFile = join(root, "result.json")
        try {
          await main([root, "-o", outFile, "--compact"])
          expect(spy).not.toHaveBeenCalled()
          const content = readFileSync(outFile, "utf-8")
          const index = JSON.parse(content)
          expect(index["src/a.js"]).toBeDefined()
        } finally {
          rmdir(root)
        }
      })
    })

    it("help includes --files-only", async () => {
      await main(["--help"], cap)
      expect(cap.output()).toContain("--files-only")
    })

    it("help says that files outside the folder are not listed", async () => {
      await main(["--help"], cap)
      expect(cap.output()).toMatch(
        /Only the files in \[dir\] are read[^.]*not listed\./
      )
    })

    it("help includes --transitive", async () => {
      await main(["--help"], cap)
      expect(cap.output()).toContain("--transitive")
    })

    it("help includes --tests-for", async () => {
      await main(["--help"], cap)
      expect(cap.output()).toContain("--tests-for")
    })

    it("help includes --include", async () => {
      await main(["--help"], cap)
      expect(cap.output()).toContain("--include")
    })

    describe("--include", () => {
      let root

      beforeAll(() => {
        root = setupFixture({
          "src/app.js": "export function main() { return 1 }\n",
          "shared/utils.js": "export function util() { return 2 }\n",
          "vendor/lib.js": "export function lib() { return 3 }\n"
        })
      })

      afterAll(() => {
        rmdir(root)
      })

      it("--include scans only specified directories", async () => {
        await main([root, "--include", "src", "--compact"], cap)
        const index = JSON.parse(cap.output())
        expect(Object.keys(index)).toEqual(["src/app.js"])
      })

      it("multiple --include flags scan multiple directories", async () => {
        await main(
          [root, "--include", "src", "--include", "shared", "--compact"],
          cap
        )
        const index = JSON.parse(cap.output())
        expect(Object.keys(index).sort()).toEqual([
          "shared/utils.js",
          "src/app.js"
        ])
      })

      it("--include with --exclude narrows then removes", async () => {
        const rootWithCoverage = setupFixture({
          "src/app.js": "export function main() {}\n",
          "src/coverage/report.js": "export function report() {}\n",
          "shared/utils.js": "export function util() {}\n"
        })
        try {
          await main(
            [
              rootWithCoverage,
              "--include",
              "src",
              "--exclude",
              "coverage",
              "--compact"
            ],
            cap
          )
          const index = JSON.parse(cap.output())
          expect(Object.keys(index)).toEqual(["src/app.js"])
        } finally {
          rmdir(rootWithCoverage)
        }
      })
    })

    describe("--exclude", () => {
      let root

      beforeAll(() => {
        root = setupFixture({
          "src/app.js": [
            "import { helper } from './utils/helper.js'",
            "export function main() { return helper() }"
          ].join("\n"),
          "src/utils/helper.js": "export function helper() { return 1 }\n",
          "src/coverage/report.js": "export function report() {}\n",
          "src/scripts/build.js": "export function build() {}\n"
        })
      })

      afterAll(() => {
        rmdir(root)
      })

      it("--exclude skips matching directories", async () => {
        await main([root, "--exclude", "coverage", "--compact"], cap)
        const index = JSON.parse(cap.output())
        expect(Object.keys(index)).not.toContain("src/coverage/report.js")
        expect(Object.keys(index)).toContain("src/app.js")
      })

      it("multiple --exclude flags are additive", async () => {
        await main(
          [root, "--exclude", "coverage", "--exclude", "scripts", "--compact"],
          cap
        )
        const index = JSON.parse(cap.output())
        expect(Object.keys(index)).not.toContain("src/coverage/report.js")
        expect(Object.keys(index)).not.toContain("src/scripts/build.js")
        expect(Object.keys(index)).toContain("src/app.js")
      })
    })
  })
})
