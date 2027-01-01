import { spawnSync } from "node:child_process"
import {
  closeSync,
  existsSync,
  linkSync,
  openSync,
  readFileSync,
  rmSync
} from "node:fs"
import { join } from "node:path"

import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi
} from "vitest"

import { startXray } from "./helpers/command.js"
import { setupFixture } from "./helpers/fixtures.js"
import { HANG_LIMIT_MS } from "./helpers/hangLimit.js"
import {
  readBoth,
  readLate,
  readOnceSaid,
  runInShell,
  viaShell,
  viaSpawn,
  XRAY
} from "./helpers/pipelines.js"

vi.setConfig({ testTimeout: HANG_LIMIT_MS })

// Long paths make every output mode more than twice what a pipe holds, with
// few files to scan. macOS takes none of more than 1024 characters.
const MODULE_COUNT = 200
const LONG_DIRECTORY_NAME = "long-directory-name-".repeat(10)
const NESTED_DIRECTORY = Array(4).fill(LONG_DIRECTORY_NAME).join("/")
const HUB = `src/${NESTED_DIRECTORY}/hub.js`
// One test pattern keeps the scan, and so the test, fast
const FAST_CONFIG = "export default { testPatterns: ['tests/**/*.test.js'] }\n"
// $INDEX is a fifo. Opening it waits for xray to open it to write the
// index, after every warning, and closing it at once fails that write with
// EPIPE. The reader starts a moment later, when xray, had it not waited,
// would have ended.
const READER_AFTER_FAILED_INDEX =
  '{ exec 4<"$INDEX"; exec 4<&-; sleep 0.1; cat; }'
const CONFIG_KEEPING_A_TIMER =
  "setInterval(() => {}, 1000)\nexport default {}\n"
const CONFIG_FAILING = "throw new Error('config: broken')\n"
const CONFIG_REJECTING =
  "Promise.reject(new Error('config: rejected'))\nexport default {}\n"
const CONFIG_RAISING_A_WARNING =
  "process.emitWarning('config: careful')\nexport default {}\n"
// A config that writes to a stream itself, as code that runs at load may
const configWritingTo = stream =>
  `process.${stream}.write('config: loaded\\n')\nexport default {}\n`
// What a config may do with a stream while xray waits for the reader
const WAYS_TO_USE = [
  ["write", "stream.write('late')"],
  ["a write it has kept", "write('late')"],
  [
    "the write of every stream",
    "Writable.prototype.write.call(stream, 'late')"
  ],
  ["end", "stream.end('late')"],
  ["destroy", "stream.destroy()"]
]
const configUsingLater = (name, use) => `import { Writable } from "node:stream"
const stream = process.${name}
const write = stream.write.bind(stream)
setInterval(() => ${use}, 10)
${FAST_CONFIG}`
// Passes on what is written, and nothing else, such as a callback
const CONFIG_WRAPPING_WRITE = `const write = process.stdout.write.bind(process.stdout)
process.stdout.write = chunk => write(chunk)
${FAST_CONFIG}`
// Takes no more than a full disk does. Linux has it.
const FULL_DISK = "/dev/full"
// Opens a terminal, closes its far end as a terminal window does when it is
// shut, puts the near end on file descriptor $1 and runs the rest of the line
const ON_GONE_TERMINAL =
  "python3 -I -c 'import os, pty, sys; far, near = pty.openpty(); os.close(far); os.dup2(near, int(sys.argv[1])); os.execvp(sys.argv[2], sys.argv[2:])'"

const onWindows = process.platform === "win32"

// Runs the tests once for each way of joining xray to a reader. On Linux and
// macOS both run, and Windows has no sh. Pipes there are another matter: Bun
// writes to them synchronously, so xray does nothing else until somebody
// reads, and has no output left to lose when it ends.
function describeForEach(name, defineTests) {
  const readBy = createReader =>
    it.extend("reader", ({ signal }) => createReader(signal))
  describe.skipIf(onWindows)(`${name}, with sh, which Windows lacks`, () =>
    defineTests(readBy(viaShell))
  )
  describe(`${name}, started by the test`, () => defineTests(readBy(viaSpawn)))
}

function largeProject(config = FAST_CONFIG) {
  const root = setupFixture({
    "xray.config.js": config,
    [HUB]: "export const hub = 1\n",
    [moduleFile(0)]:
      "import { hub } from './hub.js'\nexport const value = hub\n",
    [testFile(0)]: ""
  })
  linkCopies(root, moduleFile)
  linkCopies(root, testFile)
  return root
}

function unparseableProject(config = FAST_CONFIG) {
  const root = setupFixture({
    "xray.config.js": config,
    [moduleFile(0)]: "export const = 1\n"
  })
  linkCopies(root, moduleFile)
  return root
}

function moduleFile(number) {
  return `src/${NESTED_DIRECTORY}/module-${number}.js`
}

function testFile(number) {
  return `tests/${NESTED_DIRECTORY}/module-${number}.test.js`
}

// Hard links: xray finds MODULE_COUNT files, and the disk holds one, which
// is all a run that is stopped before its cleanup can leave behind
function linkCopies(root, file) {
  for (let i = 1; i < MODULE_COUNT; i++) {
    linkSync(join(root, file(0)), join(root, file(i)))
  }
}

// Every warning of unparseableProject, none of them cut short
function completeWarningsIn(printed) {
  const warnings = printed.match(/^xray: warning: .*\n/gm)
  expect(warnings).toHaveLength(MODULE_COUNT)
  return warnings
}

describeForEach("CLI writing into a pipe", it => {
  let root

  beforeAll(() => {
    root = largeProject()
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it.for([
    ["default", []],
    ["--compact", ["--compact"]],
    ["--pretty", ["--pretty"]],
    ["--files-only", ["--files-only"]],
    ["--file", ["--file", HUB]],
    ["--dependents-of", ["--dependents-of", HUB]],
    ["--dependents-of --transitive", ["--dependents-of", HUB, "--transitive"]],
    ["--dependencies-of", ["--dependencies-of", HUB]],
    ["--tests-for", ["--tests-for", HUB]]
  ])(
    "delivers the whole %s output to the reader",
    async ([, flags], { reader }) => {
      const { status, stdout } = await reader.readAll([root, ...flags])
      // Lost bytes are always the last ones: no shorter JSON text would parse
      JSON.parse(stdout)
      expect(stdout.at(-1)).toBe("\n")
      expect(status).toBe(0)
    }
  )

  it("delivers the whole index to a reader that starts late and reads slowly", async ({
    reader
  }) => {
    const file = join(root, "index.json")
    await reader.readAll([root, "--compact", "-o", file])
    const { status, stdout } = await reader.readSlowly([root, "--compact"])
    expect(stdout === readFileSync(file, "utf8")).toBe(true)
    expect(status).toBe(0)
  })

  it("ends quietly with its usual exit code when the reader stops early", async ({
    reader
  }) => {
    const { status, stderr } = await reader.readStartOf("stdout", [root])
    expect(stderr).toBe("")
    expect(status).toBe(0)
  })

  it("ends quietly with its usual exit code when the reader has gone before it starts", async ({
    reader
  }) => {
    const { status, stderr } = await reader.readNothing(
      [root],
      join(root, "reader-gone")
    )
    expect(stderr).toBe("")
    expect(status).toBe(0)
  })

  it.for(["stdout", "stderr"])(
    "writes the whole -o file with its usual exit code when %s refuses writes",
    async (stream, { reader }) => {
      const file = join(root, `${stream}-refusing-writes.json`)
      // One module's entry keeps the file small
      const args = [root, "--file", moduleFile(0), "-o", file]
      const { status } = await reader.refuse(stream, args)
      JSON.parse(readFileSync(file, "utf8"))
      expect(status).toBe(0)
    }
  )
})

describeForEach("CLI writing warnings into a pipe", it => {
  let root

  beforeAll(() => {
    root = unparseableProject()
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  // On Windows xray cannot write its index before somebody reads the
  // warnings, since each write waits for the reader
  it.skipIf(onWindows)(
    "delivers every warning to a reader that starts once xray has written its index, which on Windows waits for the reader",
    async ({ reader }) => {
      // One module's entry keeps the index small
      const args = [root, "--file", moduleFile(0)]
      const { stderr } = await reader.readWarningsAfter(
        join(root, "index.json"),
        args
      )
      // and nothing else, such as a warning from Bun about xray's listeners
      expect(completeWarningsIn(stderr).join("")).toBe(stderr)
    }
  )

  it("delivers every warning, then why -o failed, to a reader that starts after a while", async ({
    signal
  }) => {
    const index = join(root, "no-such-folder", "index.json")
    // On a busy computer the write may not have failed when this starts to
    // read, and the test then shows less: the one with a fifo, below, always
    // waits for that.
    const { status, stderr } = await readLate(
      startXray([root, "-o", index], { signal })
    )
    const warnings = completeWarningsIn(stderr).join("")
    expect(stderr.slice(warnings.length)).toMatch(/^ENOENT: [^\n]*\n$/)
    expect(status).toBe(1)
  })

  it("keeps its usual exit code when the reader of warnings stops early", async ({
    reader
  }) => {
    const { status } = await reader.readStartOf("stderr", [root])
    expect(status).toBe(0)
  })

  it("delivers the whole index to the reader when stderr refuses writes", async ({
    reader
  }) => {
    const { status, stdout } = await reader.refuse("stderr", [root])
    JSON.parse(stdout)
    expect(stdout.at(-1)).toBe("\n")
    expect(status).toBe(0)
  })
})

describeForEach("CLI with a config that writes for itself", it => {
  let toStderr, toStdout

  beforeAll(() => {
    const app = { "src/app.js": "export const app = 1\n" }
    toStderr = setupFixture({
      ...app,
      "xray.config.js": configWritingTo("stderr")
    })
    toStdout = setupFixture({
      ...app,
      "xray.config.js": configWritingTo("stdout"),
      "src/broken.js": "export const = 1\n"
    })
  })

  afterAll(() => {
    for (const root of [toStderr, toStdout]) {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it("keeps its usual exit code when the config writes to a stderr that refuses writes", async ({
    reader
  }) => {
    const { status, stdout } = await reader.refuse("stderr", [toStderr])
    JSON.parse(stdout)
    expect(status).toBe(0)
  })

  it("keeps its usual exit code when the config writes to a stdout that refuses writes", async ({
    reader
  }) => {
    const file = join(toStdout, "index.json")
    const args = [toStdout, "-o", file]
    const { status, stderr } = await reader.refuse("stdout", args)
    JSON.parse(readFileSync(file, "utf8"))
    // The parse warning gives xray something to flush on stderr
    expect(stderr).toMatch(/^xray: warning: failed to parse [^\n]*\n$/)
    expect(status).toBe(0)
  })
})

describeForEach("CLI with a config that goes on while xray waits", it => {
  let root

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it.for(WAYS_TO_USE)(
    "delivers the whole index when it calls %s on stdout",
    async ([, use], { reader }) => {
      root = largeProject(configUsingLater("stdout", use))
      const { status, stdout } = await reader.readSlowly([root])
      JSON.parse(stdout.replace(/(late)*$/, ""))
      expect(status).toBe(0)
    }
  )

  it.for(WAYS_TO_USE)(
    "delivers every warning when it calls %s on stderr",
    async ([, use], { signal }) => {
      root = unparseableProject(configUsingLater("stderr", use))
      const { status, stderr } = await readLate(
        startXray([root, "--file", moduleFile(0)], { signal })
      )
      const warnings = completeWarningsIn(stderr).join("")
      expect(stderr.slice(warnings.length)).toMatch(/^(late)*$/)
      expect(status).toBe(0)
    }
  )

  it.for([
    ["and leaves nothing running", CONFIG_WRAPPING_WRITE],
    [
      "and leaves a timer running",
      `setInterval(() => {}, 1000)\n${CONFIG_WRAPPING_WRITE}`
    ]
  ])(
    "delivers the whole index, and ends, when it wraps stdout's write %s",
    async ([, config], { reader }) => {
      root = largeProject(config)
      const { status, stdout } = await reader.readSlowly([root])
      JSON.parse(stdout)
      expect(status).toBe(0)
    }
  )

  it("delivers the whole index, and exits 1, when it has let a promise fail", async ({
    reader
  }) => {
    root = largeProject(
      `Promise.reject(new Error('config: failed'))\n${FAST_CONFIG}`
    )
    const { status, stdout } = await reader.readSlowly([root])
    JSON.parse(stdout)
    expect(status).toBe(1)
  })

  // On Windows no timer runs before somebody reads the index, since the
  // write waits for the reader
  it.skipIf(onWindows)(
    "delivers the whole index, and exits 1, when it throws while xray waits, which on Windows does nothing else",
    async ({ signal }) => {
      root = largeProject(
        `setTimeout(() => { throw new Error('config: failed') }, 10)\n${FAST_CONFIG}`
      )
      const { status, stdout } = await readOnceSaid(
        "config: failed",
        startXray([root], { signal })
      )
      JSON.parse(stdout)
      expect(status).toBe(1)
    }
  )

  it("exits with the code that it sets, unless xray fails", async ({
    reader
  }) => {
    root = largeProject(`process.exitCode = 5\n${FAST_CONFIG}`)
    const found = await reader.readAll([root])
    JSON.parse(found.stdout)
    expect(found.status).toBe(5)
    const failed = await reader.readAll([root, "--file", "no-such-file.js"])
    expect(failed.status).toBe(1)
  })
})

describeForEach("CLI whose output cannot be written", it => {
  let root

  beforeAll(() => {
    root = largeProject()
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it.for([
    ["the index", () => [root]],
    ["the help", () => ["--help"]],
    ["the version", () => ["--version"]]
  ])(
    "says so and exits 1 when stdout refuses %s",
    async ([, args], { reader }) => {
      const { status, stderr } = await reader.refuse("stdout", args())
      expect(stderr).toMatch(/^Cannot write to stdout: E[^\n]*\n$/)
      expect(status).toBe(1)
    }
  )

  it.skipIf(!existsSync(FULL_DISK))(
    "says so and exits 1 when the disk is full, which takes /dev/full",
    async ({ signal }) => {
      const disk = openSync(FULL_DISK, "w")
      try {
        const { status, stderr } = await readBoth(
          startXray([root], { signal, stdout: disk })
        )
        expect(stderr).toBe(
          "Cannot write to stdout: ENOSPC: no space left on device, write\n"
        )
        expect(status).toBe(1)
      } finally {
        closeSync(disk)
      }
    }
  )
})

describeForEach("CLI ending", it => {
  let root, failingRoot, rejectingRoot, warningRoot

  beforeAll(() => {
    const app = { "src/app.js": "export const app = 1\n" }
    root = setupFixture({ ...app, "xray.config.js": CONFIG_KEEPING_A_TIMER })
    failingRoot = setupFixture({ ...app, "xray.config.js": CONFIG_FAILING })
    rejectingRoot = setupFixture({
      ...app,
      "xray.config.js": CONFIG_REJECTING
    })
    warningRoot = setupFixture({
      ...app,
      "xray.config.js": CONFIG_RAISING_A_WARNING
    })
  })

  afterAll(() => {
    for (const fixture of [root, failingRoot, rejectingRoot, warningRoot]) {
      rmSync(fixture, { recursive: true, force: true })
    }
  })

  it("ends once its output is delivered, whatever the config leaves running", async ({
    reader
  }) => {
    const { status, stdout } = await reader.readAll([root])
    JSON.parse(stdout)
    expect(status).toBe(0)
  })

  // Bun prints them in the tick after they are raised
  it("lets Bun print the warnings the config raised, however fast the reader", async ({
    reader
  }) => {
    const { status, stdout, stderr } = await reader.readAll([warningRoot])
    JSON.parse(stdout)
    expect(stderr).toMatch(/Warning: config: careful\n/)
    expect(status).toBe(0)
  })

  it("reports a promise that the config let fail, and exits 1, however fast the reader", async ({
    reader
  }) => {
    const { status, stdout, stderr } = await reader.readAll([rejectingRoot])
    JSON.parse(stdout)
    expect(stderr).toContain("config: rejected")
    expect(status).toBe(1)
  })

  it("says why the config cannot be loaded, and exits 1", async ({
    reader
  }) => {
    const { status, stdout, stderr } = await reader.readAll([failingRoot])
    expect(stdout).toBe("")
    expect(stderr).toContain("config: broken")
    expect(status).toBe(1)
  })
})

const canShutTerminals =
  !onWindows && spawnSync("python3", ["-I", "-c", "import pty"]).status === 0

// On Windows the tests of -o with a file stand for these
describe.skipIf(onWindows)(
  "CLI writing with -o to a stream or a fifo, for which Windows has no path",
  () => {
    let root

    beforeAll(() => {
      root = unparseableProject()
    })

    afterAll(() => {
      rmSync(root, { recursive: true, force: true })
    })

    it("delivers the whole index it writes with -o /dev/stdout", async ({
      signal
    }) => {
      const args = [root, "-o", "/dev/stdout"]
      const { status, stdout } = await runInShell(`${XRAY} | cat`, args, {
        signal
      })
      JSON.parse(stdout)
      expect(stdout.at(-1)).toBe("\n")
      expect(status).toBe(0)
    })

    it("delivers every warning, then why -o failed, to a reader that starts once the write has failed", async ({
      signal
    }) => {
      const index = join(root, "index.fifo")
      spawnSync("mkfifo", [index])
      const pipeline = `${XRAY} 2>&1 >/dev/null | ${READER_AFTER_FAILED_INDEX}`
      const args = [root, "-o", index]
      const { status, stdout } = await runInShell(pipeline, args, {
        env: { INDEX: index },
        signal
      })
      const warnings = completeWarningsIn(stdout).join("")
      expect(stdout).toBe(`${warnings}EPIPE: broken pipe, write\n`)
      expect(status).toBe(1)
    })
  }
)

// Python shuts the terminal's far end. On Windows the tests of a stream that
// refuses writes stand for these.
describe.skipIf(!canShutTerminals)(
  "CLI with a terminal that has gone, which takes Python and is not on Windows",
  () => {
    let root

    beforeAll(() => {
      root = setupFixture({ "src/app.js": "export const app = 1\n" })
    })

    afterAll(() => {
      rmSync(root, { recursive: true, force: true })
    })

    it("ends as usual when stdout was on it and the index goes to a file", async ({
      signal
    }) => {
      const file = join(root, "index.json")
      const pipeline = `{ ${ON_GONE_TERMINAL} 1 "$@"; echo $? >&3; }`
      const { status } = await runInShell(pipeline, [root, "-o", file], {
        signal
      })
      JSON.parse(readFileSync(file, "utf8"))
      expect(status).toBe(0)
    })

    it("ends as usual when stderr was on it and xray has nothing to warn of", async ({
      signal
    }) => {
      const pipeline = `{ ${ON_GONE_TERMINAL} 2 "$@"; echo $? >&3; }`
      const { status, stdout } = await runInShell(pipeline, [root], { signal })
      JSON.parse(stdout)
      expect(status).toBe(0)
    })
  }
)
