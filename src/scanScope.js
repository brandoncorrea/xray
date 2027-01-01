import { existsSync } from "node:fs"
import { join } from "node:path"

import { foldersUpFrom, isFile } from "./fileSystem.js"
import output from "./output.js"
import { shownPath } from "./shownPath.js"
import { isWorkspaceRoot } from "./workspace.js"

// Says on stderr when files that import the scanned ones may be outside the
// scan
export function warnOfNarrowScope(directory, include) {
  const project = enclosingProject(directory)
  if (project !== directory) {
    output.error(
      `xray: warning: only files in ${shownPath(directory)} are read. ` +
        `Files elsewhere in ${shownPath(project)} that import them, and their tests, ` +
        `are not listed. To list them, scan ${shownPath(project)}.\n`
    )
  }
  if (include.length) {
    output.error(
      "xray: warning: include leaves out all but " +
        `${include.join(", ")}. Files elsewhere that import what is listed ` +
        "are not listed.\n"
    )
  }
}

// The git repository around the folder. Without one, the workspace, or the
// package the folder is in, or the folder itself.
function enclosingProject(directory) {
  const folders = foldersUpFrom(directory)
  return (
    folders.find(folder => existsSync(join(folder, ".git"))) ??
    folders.findLast(isWorkspaceRoot) ??
    folders.find(folder => isFile(join(folder, "package.json"))) ??
    directory
  )
}
