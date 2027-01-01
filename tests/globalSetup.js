import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// Where os.tmpdir looks, on Windows and elsewhere
const VARIABLES = ["TMPDIR", "TEMP", "TMP"]

// Gives a run one temporary folder for all that its tests write, and removes
// it at the end, also when someone stops the run. The tests remove what they
// write themselves, but one that hangs never gets to that.
export default function () {
  const folder = mkdtempSync(join(tmpdir(), "xray-tests-"))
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
