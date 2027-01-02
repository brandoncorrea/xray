import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import { fileURLToPath } from "node:url"

import { inject } from "vitest"

const CLI = fileURLToPath(new URL("../../src/cli.js", import.meta.url))
const compiled = inject("compiledCommand")

export const SOURCE = [process.execPath, "--no-env-file", CLI]

// How to start xray: the one that compiledCommand.js has built for the
// integration tests, or else the source
export const COMMAND = compiled ? [compiled] : SOURCE

// The signal, that of a test, ends xray when the test's time is up
export function startXray(
  args,
  { cwd = tmpdir(), env, signal, stdout = "pipe", stderr = "pipe" }
) {
  const [program, ...flags] = COMMAND
  return spawn(program, [...flags, ...args], {
    cwd,
    stdio: ["ignore", stdout, stderr],
    env: { ...process.env, ...env },
    signal
  })
}
