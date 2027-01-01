import { readdirSync } from "node:fs"
import { extname, join } from "node:path"

import output from "./output.js"
import { shownPath } from "./shownPath.js"

const FOLDERS_NEVER_READ = ["node_modules", ".git"]

// Kinds of files that hold imports. xray reads those that the config's
// extensions name, and has no parser for the last four.
const IMPORTING_KINDS = [
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".astro",
  ".vue",
  ".svelte",
  ".mdx",
  ".marko"
]

// The files to read, in alphabetical order, and all others
export function discoverFiles(baseDir, { extensions, exclude, include }) {
  const excludeRegExp = exclude.map(toExcludeRegExp)
  const found = walk(baseDir, "", excludeRegExp).filter(file =>
    matchesInclude(file, include)
  )
  const isRead = file => extensions.some(extension => file.endsWith(extension))
  return {
    files: found.filter(isRead).sort(),
    others: found.filter(file => !isRead(file))
  }
}

function walk(baseDir, folder, excludeRegExp) {
  const files = []
  for (const entry of entriesIn(baseDir, folder)) {
    const path = folder + entry.name
    if (entry.isDirectory()) {
      if (isWalked(entry.name, `${path}/`, excludeRegExp)) {
        for (const file of walk(baseDir, `${path}/`, excludeRegExp)) {
          files.push(file)
        }
      }
    } else {
      files.push(path)
    }
  }
  return files
}

// Without the folder to scan there is nothing to give. Any other that cannot
// be read is told, and passed over.
function entriesIn(baseDir, folder) {
  const path = join(baseDir, folder)
  try {
    return readdirSync(path, { withFileTypes: true })
  } catch (error) {
    if (!folder) throw error
    output.error(
      `xray: warning: failed to read ${shownPath(path)}, ` +
        `so files are missing from the index: ${error.message}\n`
    )
    return []
  }
}

function isWalked(name, folder, excludeRegExp) {
  return (
    !FOLDERS_NEVER_READ.includes(name) &&
    !excludeRegExp.some(re => re.test(folder))
  )
}

function matchesInclude(file, include) {
  return (
    !include.length ||
    include.some(path => file.startsWith(`${path}/`) || file === path)
  )
}

function toExcludeRegExp(exclusion) {
  return RegExp(`(^|/)${RegExp.escape(exclusion)}/`)
}

// How many files there are of each kind that holds imports
export function countByKind(files) {
  const counts = {}
  for (const kind of files.map(file => extname(file))) {
    if (IMPORTING_KINDS.includes(kind)) counts[kind] = (counts[kind] ?? 0) + 1
  }
  return counts
}
