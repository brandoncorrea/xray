import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { buildCommand } from "../../scripts/buildCommand.js"

// Builds the command once for a run, in the folder that globalSetup.js
// removes at the end
export default async function ({ provide }) {
  const folder = mkdtempSync(join(tmpdir(), "xray-compiled-"))
  provide("compiledCommand", await buildCommand(join(folder, "xray")))
}
