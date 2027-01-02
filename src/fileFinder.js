import { basename, dirname } from "node:path"

import { entriesIn, isFile, isFolder } from "./fileSystem.js"
import { alikeName } from "./folders.js"
import { remembering } from "./remembering.js"

// Gives a function that tells whether a path is a file, as isFile does, for
// many paths in few folders, most of which are not there. It reads each folder
// once, and asks the disk only about a name that the folder may have. It keeps
// those names, so one serves one scan.
export function createFileFinder() {
  const alikeNamesIn = remembering(readAlikeNames)

  return path => {
    const alikeNames = alikeNamesIn(dirname(path))
    const mayBeThere = alikeNames?.has(alikeName(basename(path))) ?? true
    return mayBeThere && isFile(path)
  }
}

// Undefined for a folder that gives no list, and may have any file
function readAlikeNames(folder) {
  if (!isFolder(folder)) return new Set()
  try {
    return new Set(entriesIn(folder).map(({ name }) => alikeName(name)))
  } catch {}
}
