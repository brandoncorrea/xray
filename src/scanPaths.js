import { isAbsolute, relative, resolve } from "node:path"

import { distinct } from "./distinct.js"
import { realPath } from "./fileSystem.js"
import { shownPath } from "./shownPath.js"

// Gives a function that turns any path to a file, absolute or from the
// folder scanned, into the paths that the index has for it: as named, and
// as the disk has it, without links and in its own upper and lower case.
// When the index has neither, it is the one that is in the folder, if any.
// The folder scanned itself is '.'.
export function createScanPaths(directory, isScanned) {
  const realDirectory = realPath(directory)
  const pathIn = (folder, file) => shownPath(relative(folder, file)) || "."
  return path => {
    const file = resolve(directory, path)
    const asNamed = pathIn(directory, file)
    const real = pathIn(realDirectory, realPath(file))
    const paths = distinct([asNamed, real])
    const scanned = paths.filter(isScanned)
    return scanned.length ? scanned : [paths.find(isInside) ?? asNamed]
  }
}

// Whether a path relative to a folder stays in it. To another drive of
// Windows there is no relative path, so relative() gives an absolute one.
export function isInside(relativePath) {
  return !/^\.\.(?:[\\/]|$)/.test(relativePath) && !isAbsolute(relativePath)
}

// A folder as someone types it, such as src\lib or ./src/, as the index
// would write it
export function typedFolder(directory, folder) {
  return shownPath(relative(directory, resolve(directory, withSlashes(folder))))
}

// Paths typed on Windows have \, which cannot be in a name there, and next
// to never is anywhere else
export function withSlashes(path) {
  return path.replaceAll("\\", "/")
}
