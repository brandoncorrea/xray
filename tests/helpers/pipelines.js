import { spawn } from "node:child_process"
import { closeSync, existsSync, openSync, statSync } from "node:fs"
import { devNull } from "node:os"
import { text } from "node:stream/consumers"
import { setTimeout as wait } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const POLL_INTERVAL_MS = 10
const CLI = fileURLToPath(new URL("../../src/cli.js", import.meta.url))

// The xray command line, as runInShell hands it to sh. A pipeline's exit
// status is the reader's and not every sh has pipefail, so xray's own
// status goes to file descriptor 3.
export const XRAY = '{ "$@"; echo $? >&3; }'

// Kills the pipeline's whole process group, whose id is $$, once the test
// lets go of file descriptor 4: when its signal says that its time is up, or
// when the test itself has gone. It ignores SIGPIPE, so that it still does
// so when nothing reads what the pipeline says.
const GUARD = "( trap '' PIPE; read _ <&4; kill -9 -$$ ) &"

// sh joins xray to the reader with a real pipe, as `xray … | reader` does.
// The pipeline runs in a process group of its own, and once it has ended,
// what is left of the group, the guard included, is killed.
export async function runInShell(pipeline, args, { env, signal }) {
  const script = `${GUARD} { ${pipeline}; } 4<&-; kill -9 -$$`
  const shell = spawn(
    "sh",
    ["-c", script, "sh", process.execPath, CLI, ...args],
    {
      stdio: ["ignore", "pipe", "pipe", "pipe", "pipe"],
      env: { ...process.env, ...env },
      detached: true
    }
  )
  const [, output, errors, xrayStatus, held] = shell.stdio
  signal.addEventListener("abort", () => held.destroy())
  const [stdout, stderr, status] = await Promise.all(
    [output, errors, xrayStatus].map(stream => text(stream))
  )
  return { status: Number.parseInt(status, 10), stdout, stderr }
}

// What a reader can do to xray, done by sh, until the signal ends it. Each
// gives xray's exit status and what was read.
export const viaShell = signal => ({
  readAll: args => runInShell(`${XRAY} | cat`, args, { signal }),

  // Reads 100 characters of one stream, and closes it
  readStartOf: (stream, args) =>
    runInShell(
      stream === "stdout"
        ? `${XRAY} | head -c 100`
        : `${XRAY} 2>&1 >/dev/null | head -c 100`,
      args,
      { signal }
    ),

  // The reader closes its end of the pipe and leaves a mark at $READER_GONE,
  // and only then does xray start
  readNothing: (args, mark) =>
    runInShell(
      `{ until [ -e "$READER_GONE" ]; do sleep 0.01; done; ${XRAY}; } ` +
        '| { exec <&-; : >"$READER_GONE"; }',
      args,
      { env: { READER_GONE: mark }, signal }
    ),

  // Gives xray one stream that refuses writes
  refuse: (stream, args, env) =>
    runInShell(`${XRAY} ${stream === "stdout" ? 1 : 2}</dev/null | cat`, args, {
      env,
      signal
    }),

  // Reads the warnings only once xray has written its index to the file.
  // Every warning comes before the index, so by then they fill the pipe
  // and the rest are waiting inside xray.
  readWarningsAfter: async (index, args) => {
    const { status, stdout } = await runInShell(
      `${XRAY} 2>&1 >"$INDEX" ` +
        '| { until [ -s "$INDEX" ]; do sleep 0.01; done; cat; }',
      args,
      { env: { INDEX: index }, signal }
    )
    return { status, stderr: stdout }
  }
})

// The same without sh, which Windows lacks
export const viaNode = signal => ({
  readAll: args => readBoth(startXray(args, { signal })),

  readStartOf: async (stream, args) => {
    const xray = startXray(args, { signal })
    const other = xray[stream === "stdout" ? "stderr" : "stdout"]
    xray[stream].once("data", () => xray[stream].destroy())
    const [status, unread] = await Promise.all([ended(xray), text(other)])
    return stream === "stdout"
      ? { status, stderr: unread }
      : { status, stdout: unread }
  },

  // xray takes longer to start than this takes to close the pipe
  readNothing: args => {
    const xray = startXray(args, { signal })
    xray.stdout.destroy()
    return readBoth(xray)
  },

  refuse: async (stream, args, env) => {
    const readOnly = openSync(devNull, "r")
    try {
      return await readBoth(
        startXray(args, { env, signal, [stream]: readOnly })
      )
    } finally {
      closeSync(readOnly)
    }
  },

  readWarningsAfter: async (index, args) => {
    const xray = startXray([...args, "-o", index], { signal })
    const status = ended(xray)
    await Promise.race([status, written(index, signal)])
    return { stderr: await text(xray.stderr), status: await status }
  }
})

// The signal, that of a test, ends xray when the test's time is up
export function startXray(
  args,
  { env, signal, stdout = "pipe", stderr = "pipe" }
) {
  return spawn(process.execPath, [CLI, ...args], {
    stdio: ["ignore", stdout, stderr],
    env: { ...process.env, ...env },
    signal
  })
}

export async function readBoth(xray) {
  const [status, stdout, stderr] = await Promise.all([
    ended(xray),
    readUnlessClosed(xray.stdout),
    readUnlessClosed(xray.stderr)
  ])
  return { status, stdout, stderr }
}

function readUnlessClosed(stream) {
  return !stream || stream.destroyed ? "" : text(stream)
}

async function written(file, signal) {
  while (!(existsSync(file) && statSync(file).size)) {
    await wait(POLL_INTERVAL_MS, undefined, { signal })
  }
}

// Gives the exit status, or fails when a signal ended xray
function ended(xray) {
  return new Promise((resolve, reject) => {
    xray.on("error", reject)
    xray.on("close", (status, signal) =>
      signal
        ? reject(new Error(`xray was ended by ${signal}`))
        : resolve(status)
    )
  })
}
