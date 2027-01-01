import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Where os.tmpdir looks, on Windows and elsewhere
const VARIABLES = ["TMPDIR", "TEMP", "TMP"]
const DAY_MS = 24 * 60 * 60 * 1000

// Gives a run one temporary folder for all that its tests write, and removes
// it at the end, also when someone stops the run. The tests remove what they
// write themselves, but one that hangs never gets to that. A run that is
// killed cannot remove its folder, so one that starts a day later does.
export default function () {
  removeFoldersOfKilledRuns()
  const folder = mkdtempSync(join(tmpdir(), `xray-tests-${process.pid}-`))
  const removeFolder = () => rmSync(folder, { recursive: true, force: true })
  const before = VARIABLES.map(name => [name, process.env[name]])
  for (const name of VARIABLES) process.env[name] = folder
  process.once("exit", removeFolder)

  return () => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    process.removeListener("exit", removeFolder)
    removeFolder()
  }
}

function removeFoldersOfKilledRuns() {
  for (const name of readdirSync(tmpdir())) {
    const pid = name.match(/^xray-tests-(\d+)-/)?.[1]
    if (!pid || !hasEnded(Number(pid))) continue
    const folder = join(tmpdir(), name)
    // Another user's stays, and another run may be removing it as well
    try {
      if (isDayOld(folder)) rmSync(folder, { recursive: true, force: true })
    } catch {}
  }
}

// A run in a container that shares the folder for temporary files has a
// process that cannot be seen from here. No run lasts as long as this.
function isDayOld(folder) {
  return Date.now() - statSync(folder).mtimeMs > DAY_MS
}

// Signal 0 only asks for the process. One of another user refuses it, and so
// is there.
function hasEnded(pid) {
  try {
    process.kill(pid, 0)
    return false
  } catch (error) {
    return error.code === "ESRCH"
  }
}
