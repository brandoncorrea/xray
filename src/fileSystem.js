import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, relative, sep } from "node:path"

import { remembering } from "./remembering.js"

// A path that cannot be read, for whatever reason, counts as not there
export function isFile(path) {
  return statOrNothing(path)?.isFile()
}

export function isFolder(path) {
  return statOrNothing(path)?.isDirectory()
}

// What is in the folder, by name. The file system has an order of its own,
// which differs between systems, and would make the index differ too.
export function entriesIn(folder) {
  return readdirSync(folder, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1
  )
}

// Without the mark that some Windows programs put at the start of a file
export function readText(path) {
  const text = readFileSync(path, "utf-8")
  return text.startsWith("\uFEFF") ? text.slice(1) : text
}

// The path without links in it, in the upper and lower case the disk has
// for it, or as given when nothing is there
export function realPath(path) {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

// Gives a function that tells whether a path leads to this project, seen from
// a folder in it. A link in node_modules may do so. All else there is from
// elsewhere. It keeps where each path leads, so one serves one scan.
export function createOwnCheck() {
  const realPathOf = remembering(realPath)
  return (path, folder) => {
    const way = relative(realPathOf(folder), realPathOf(path))
    return !way.split(sep).includes("node_modules")
  }
}

// The folder itself, the folder it is in, and so on to the root
export function foldersUpFrom(folder) {
  const parent = dirname(folder)
  return parent === folder ? [folder] : [folder, ...foldersUpFrom(parent)]
}

function statOrNothing(path) {
  try {
    // Most paths tried are not there, and an error for each is slow to make
    return statSync(path, { throwIfNoEntry: false })
  } catch {}
}
