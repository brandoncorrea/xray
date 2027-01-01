import { rmSync } from "node:fs"
import { join } from "node:path"

import { vi } from "vitest"

import { DEFAULTS } from "../../src/config.js"
import output from "../../src/output.js"
import { scan } from "../../src/scan.js"
import { shownPath } from "../../src/shownPath.js"
import { setupFixture } from "./fixtures.js"

// Scans a project made of these files, from its root or from `folder` in
// it. The warnings have the project's temporary path taken out.
export function scanProject(
  files,
  { folder = "", options = {}, config = {} } = {}
) {
  const root = setupFixture(files)
  const spy = vi.spyOn(output, "error")
  try {
    const index = scan(join(root, folder), options, { ...DEFAULTS, ...config })
    const warnings = spy.mock.calls.map(([message]) =>
      message.replaceAll(shownPath(root), "<project>")
    )
    return { index, warnings }
  } finally {
    spy.mockRestore()
    rmSync(root, { recursive: true, force: true })
  }
}
