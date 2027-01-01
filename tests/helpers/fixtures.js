import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export function setupFixture(files) {
  const root = mkdtempSync(join(tmpdir(), "xray-test-"))
  for (const [filePath, content] of Object.entries(files)) {
    const full = join(root, filePath)
    mkdirSync(join(full, ".."), { recursive: true })
    writeFileSync(full, content)
  }
  return root
}

// Gives whether it made a link that can be followed. Windows lets only some
// users make one to a file. A hard link is a second name for the same file.
export function linkFile(target, path) {
  try {
    symlinkSync(target, path)
    return true
  } catch {
    linkSync(target, path)
    return false
  }
}
