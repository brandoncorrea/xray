import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { linkSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { setupFixture } from './helpers/fixtures.js'

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url))
// The xray command line, as runPipeline hands it to sh. A pipeline's exit
// status is the reader's and not every sh has pipefail, so xray's own
// status goes to file descriptor 3.
const XRAY = '{ "$@"; echo $? >&3; }'
// The reader closes its end of the pipe and leaves a mark at $READER_GONE,
// and only then does xray start
const XRAY_AFTER_READER_HAS_GONE = `{ until [ -e "$READER_GONE" ]; do sleep 0.01; done; ${XRAY}; } | { exec <&-; : >"$READER_GONE"; }`
const MODULE_COUNT = 400
// Long paths make every output mode several times larger than a pipe buffer
const LONG_DIRECTORY_NAME = 'long-directory-name-'.repeat(10)
const NESTED_DIRECTORY = Array(3).fill(LONG_DIRECTORY_NAME).join('/')
const HUB = `src/${NESTED_DIRECTORY}/hub.js`
// One test pattern keeps the scan, and so the test, fast
const FAST_CONFIG = "export default { testPatterns: ['tests/**/*.test.js'] }\n"
// Starts reading only once xray has written its index to $INDEX. Every
// warning comes before the index, so by then they fill the pipe and the
// rest are waiting inside xray.
const READER_AFTER_INDEX = '{ until [ -s "$INDEX" ]; do sleep 0.01; done; cat; }'
// $INDEX is a fifo. Opening it waits for xray to open it to write the
// index, after every warning, and closing it at once fails that write with
// EPIPE. The reader starts a moment later, when xray, had it not waited,
// would have ended.
const READER_AFTER_FAILED_INDEX =
  '{ exec 4<"$INDEX"; exec 4<&-; sleep 0.1; cat; }'
// Well past a normal run, and short of the test's own timeout
const HANG_LIMIT_MS = 3000
// Kills the pipeline's whole process group, whose id is $$, if it is still
// running after HANG_LIMIT_MS. It ignores SIGPIPE so that it still does so
// when the test has gone and nothing reads what it says.
const WATCHDOG = `( trap '' PIPE; sleep ${HANG_LIMIT_MS / 1000}; echo hung >&3; kill -9 -$$ ) &`
const CONFIG_KEEPING_A_TIMER = 'setInterval(() => {}, 1000)\nexport default {}\n'
const CONFIG_EXITING_ON_NEXT_TICK =
  'process.nextTick(() => process.exit(3))\nexport default {}\n'
const CONFIG_RAISING_A_WARNING =
  "process.emitWarning('config: careful')\nexport default {}\n"
// A config that writes to a stream itself, as code that runs at load may
const configWritingTo = stream =>
  `process.${stream}.write('config: loaded\\n')\nexport default {}\n`
// Preloads, run before xray, that redefine process.stdout: what stdout
// then is, the preload's file and its code
const PRELOADS = [
  [
    'a plain value',
    'plain-value.mjs',
    "Object.defineProperty(process, 'stdout', { value: process.stdout, " +
      'writable: true, configurable: true, enumerable: true })\n'
  ],
  [
    'fixed so that it cannot be redefined',
    'fixed.mjs',
    "Object.defineProperty(process, 'stdout', { configurable: false })\n"
  ]
]
// Opens a terminal, closes its far end as a terminal window does when it is
// shut, puts the near end on file descriptor $1 and runs the rest of the line
const ON_GONE_TERMINAL = "python3 -I -c 'import os, pty, sys; far, near = pty.openpty(); os.close(far); os.dup2(near, int(sys.argv[1])); os.execvp(sys.argv[2], sys.argv[2:])'"

// Windows has no sh, and there Node writes to pipes synchronously, so
// output cannot be cut off the way these tests check for
const describeWithSh = describe.skipIf(process.platform === 'win32')
const hasPython = spawnSync('python3', ['-I', '-c', 'import pty']).status === 0
const describeWithPty =
  describe.skipIf(process.platform === 'win32' || !hasPython)

// sh joins xray to the reader with a real pipe, as `xray … | reader` does.
// The pipeline runs in a process group of its own, and once it has ended,
// what is left of the group, the watchdog included, is killed.
async function runPipeline(pipeline, args, env = {}) {
  const script = `${WATCHDOG} ${pipeline}; kill -9 -$$`
  const shellArgs = ['-c', script, 'sh', process.execPath, CLI, ...args]
  const stdio = ['ignore', 'pipe', 'pipe', 'pipe']
  const options = { stdio, env: { ...process.env, ...env }, detached: true }
  const shell = spawn('sh', shellArgs, options)
  const [stdout, stderr, xrayStatus] = await Promise.all(
    shell.stdio.slice(1).map(stream => text(stream))
  )
  if (xrayStatus.includes('hung'))
    throw new Error(`The pipeline was still running after ${HANG_LIMIT_MS} ms`)
  return { status: Number.parseInt(xrayStatus, 10), stdout, stderr }
}

function largeProject() {
  const root = setupFixture({
    'xray.config.js': FAST_CONFIG,
    [HUB]: 'export const hub = 1\n',
    [moduleFile(0)]: "import { hub } from './hub.js'\nexport const value = hub\n",
    [testFile(0)]: ''
  })
  linkCopies(root, moduleFile)
  linkCopies(root, testFile)
  return root
}

function unparseableProject() {
  const root = setupFixture({
    'xray.config.js': FAST_CONFIG,
    [moduleFile(0)]: 'export const = 1\n'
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
  for (let i = 1; i < MODULE_COUNT; i++)
    linkSync(join(root, file(0)), join(root, file(i)))
}

describeWithSh('CLI writing into a pipe', () => {
  let root

  beforeAll(() => {
    root = largeProject()
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it.concurrent.for([
    ['default', []],
    ['--compact', ['--compact']],
    ['--pretty', ['--pretty']],
    ['--files-only', ['--files-only']],
    ['--file', ['--file', HUB]],
    ['--dependents-of', ['--dependents-of', HUB]],
    ['--dependents-of --transitive', ['--dependents-of', HUB, '--transitive']],
    ['--dependencies-of', ['--dependencies-of', HUB]],
    ['--tests-for', ['--tests-for', HUB]]
  ])('delivers the whole %s output to the reader', async ([, flags], { expect }) => {
    const { stdout } = await runPipeline(`${XRAY} | cat`, [root, ...flags])
    // Lost bytes are always the last ones: no shorter JSON text would parse
    JSON.parse(stdout)
    expect(stdout.at(-1)).toBe('\n')
  })

  it.concurrent('delivers the whole index it writes with -o /dev/stdout', async ({ expect }) => {
    const args = [root, '-o', '/dev/stdout']
    const { status, stdout } = await runPipeline(`${XRAY} | cat`, args)
    JSON.parse(stdout)
    expect(stdout.at(-1)).toBe('\n')
    expect(status).toBe(0)
  })

  it.concurrent('ends quietly with its usual exit code when the reader stops early', async ({ expect }) => {
    const pipeline = `${XRAY} | head -c 100`
    const { status, stderr } = await runPipeline(pipeline, [root])
    expect(stderr).toBe('')
    expect(status).toBe(0)
  })

  it.concurrent('ends quietly with its usual exit code when the reader has gone before it starts', async ({ expect }) => {
    const pipeline = XRAY_AFTER_READER_HAS_GONE
    const env = { READER_GONE: join(root, 'reader-gone') }
    const { status, stderr } = await runPipeline(pipeline, [root], env)
    expect(stderr).toBe('')
    expect(status).toBe(0)
  })

  it.concurrent.for([
    ['stdout', '1</dev/null'],
    ['stderr', '2</dev/null']
  ])('writes the whole -o file with its usual exit code when %s refuses writes', async ([name, readOnly], { expect }) => {
    const file = join(root, `${name}-refusing-writes.json`)
    // One module's entry keeps the file small
    const args = [root, '--file', moduleFile(0), '-o', file]
    const { status } = await runPipeline(`${XRAY} ${readOnly}`, args)
    JSON.parse(readFileSync(file, 'utf8'))
    expect(status).toBe(0)
  })
})

describeWithSh('CLI writing warnings into a pipe', () => {
  let root

  beforeAll(() => {
    root = unparseableProject()
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('delivers every warning to a reader that starts once xray has written its index', async () => {
    const pipeline = `${XRAY} 2>&1 >"$INDEX" | ${READER_AFTER_INDEX}`
    const env = { INDEX: join(root, 'index.json') }
    // One module's entry keeps the index small
    const args = [root, '--file', moduleFile(0)]
    const { stdout } = await runPipeline(pipeline, args, env)
    const completeWarnings = stdout.match(/^xray: warning: .*\n/gm)
    expect(completeWarnings).toHaveLength(MODULE_COUNT)
    // and nothing else, such as a warning from Node about xray's listeners
    expect(completeWarnings.join('')).toBe(stdout)
  })

  it('delivers every warning, then why -o failed, to a reader that starts once the write has failed', async () => {
    const index = join(root, 'index.fifo')
    spawnSync('mkfifo', [index])
    const pipeline = `${XRAY} 2>&1 >/dev/null | ${READER_AFTER_FAILED_INDEX}`
    const args = [root, '-o', index]
    const env = { INDEX: index }
    const { status, stdout } = await runPipeline(pipeline, args, env)
    const completeWarnings = stdout.match(/^xray: warning: .*\n/gm)
    expect(completeWarnings).toHaveLength(MODULE_COUNT)
    const warnings = completeWarnings.join('')
    expect(stdout).toBe(`${warnings}EPIPE: broken pipe, write\n`)
    expect(status).toBe(1)
  })

  it('keeps its usual exit code when the reader of warnings stops early', async () => {
    const pipeline = `${XRAY} 2>&1 >/dev/null | head -c 100`
    const { status } = await runPipeline(pipeline, [root])
    expect(status).toBe(0)
  })

  it('delivers the whole index to the reader when stderr refuses writes', async () => {
    const pipeline = `${XRAY} 2</dev/null | cat`
    const { status, stdout } = await runPipeline(pipeline, [root])
    JSON.parse(stdout)
    expect(stdout.at(-1)).toBe('\n')
    expect(status).toBe(0)
  })
})

describeWithSh('CLI with a config that writes for itself', () => {
  let toStderr, toStdout

  beforeAll(() => {
    const app = { 'src/app.js': 'export const app = 1\n' }
    toStderr = setupFixture({
      ...app,
      'xray.config.js': configWritingTo('stderr')
    })
    toStdout = setupFixture({
      ...app,
      'xray.config.js': configWritingTo('stdout'),
      'src/broken.js': 'export const = 1\n'
    })
  })

  afterAll(() => {
    for (const root of [toStderr, toStdout])
      rmSync(root, { recursive: true, force: true })
  })

  it('keeps its usual exit code when the config writes to a stderr that refuses writes', async () => {
    const pipeline = `${XRAY} 2</dev/null | cat`
    const { status, stdout } = await runPipeline(pipeline, [toStderr])
    JSON.parse(stdout)
    expect(status).toBe(0)
  })

  it('keeps its usual exit code when the config writes to a stdout that refuses writes', async () => {
    const file = join(toStdout, 'index.json')
    const args = [toStdout, '-o', file]
    const { status, stderr } = await runPipeline(`${XRAY} 1</dev/null`, args)
    JSON.parse(readFileSync(file, 'utf8'))
    // The parse warning gives xray something to flush on stderr
    expect(stderr).toMatch(/^xray: warning: failed to parse [^\n]*\n$/)
    expect(status).toBe(0)
  })
})

describeWithPty('CLI with a terminal that has gone', () => {
  let root

  beforeAll(() => {
    root = setupFixture({ 'src/app.js': 'export const app = 1\n' })
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('ends as usual when stdout was on it and the index goes to a file', async () => {
    const file = join(root, 'index.json')
    const pipeline = `{ ${ON_GONE_TERMINAL} 1 "$@"; echo $? >&3; }`
    const { status } = await runPipeline(pipeline, [root, '-o', file])
    JSON.parse(readFileSync(file, 'utf8'))
    expect(status).toBe(0)
  })

  it('ends as usual when stderr was on it and xray has nothing to warn of', async () => {
    const pipeline = `{ ${ON_GONE_TERMINAL} 2 "$@"; echo $? >&3; }`
    const { status, stdout } = await runPipeline(pipeline, [root])
    JSON.parse(stdout)
    expect(status).toBe(0)
  })
})

describeWithSh('CLI after a preload has redefined process.stdout', () => {
  let root

  beforeAll(() => {
    const files = PRELOADS.map(([, file, code]) => [`preloads/${file}`, code])
    root = setupFixture({
      'src/app.js': 'export const app = 1\n',
      ...Object.fromEntries(files)
    })
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it.for(PRELOADS)('keeps its usual exit code when stdout refuses writes and is %s', async ([, file]) => {
    const preload = join(root, 'preloads', file)
    const env = { NODE_OPTIONS: `--import "${preload}"` }
    const pipeline = `${XRAY} 1</dev/null`
    const { status, stderr } = await runPipeline(pipeline, [root], env)
    expect(stderr).toBe('')
    expect(status).toBe(0)
  })
})

describeWithSh('CLI ending', () => {
  let root, exitingRoot, warningRoot

  beforeAll(() => {
    const app = { 'src/app.js': 'export const app = 1\n' }
    root = setupFixture({ ...app, 'xray.config.js': CONFIG_KEEPING_A_TIMER })
    exitingRoot = setupFixture({
      ...app,
      'xray.config.js': CONFIG_EXITING_ON_NEXT_TICK
    })
    warningRoot = setupFixture({
      ...app,
      'xray.config.js': CONFIG_RAISING_A_WARNING
    })
  })

  afterAll(() => {
    for (const fixture of [root, exitingRoot, warningRoot])
      rmSync(fixture, { recursive: true, force: true })
  })

  it('ends once its output is delivered, whatever the config leaves running', async () => {
    const { status, stdout } = await runPipeline(XRAY, [root])
    JSON.parse(stdout)
    expect(status).toBe(0)
  })

  // As 0.1.0 does. xray waits to flush each stream that anything has
  // fetched, however briefly, and only that wait gives what the config
  // queued a chance to run.
  it('ends before anything the config queued can run when nothing has fetched stdout or stderr', async () => {
    const args = [exitingRoot, '-o', join(exitingRoot, 'index.json')]
    const { status } = await runPipeline(XRAY, args)
    expect(status).toBe(0)
  })

  // Even when the pipe takes the whole index at once, xray waits to flush
  // stdout, which it fetched to write the index, and Node prints the
  // warnings it has queued before xray ends
  it('lets Node print the warnings the config raised, however little it wrote', async () => {
    const { status, stdout, stderr } = await runPipeline(XRAY, [warningRoot])
    JSON.parse(stdout)
    expect(stderr).toMatch(/Warning: config: careful\n/)
    expect(status).toBe(0)
  })
})
