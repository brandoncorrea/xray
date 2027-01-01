import { join } from "node:path"

import { isFile } from "./fileSystem.js"
import { createFolderFinder } from "./folderPatterns.js"
import { isString } from "./isString.js"
import { readLernaConfig, readManifest, readPnpmWorkspace } from "./manifest.js"
import output from "./output.js"
import { withSlashes } from "./scanPaths.js"
import { listPlaces, LISTS_MAY_BE_SHORT } from "./shortfalls.js"
import { shownPath } from "./shownPath.js"
import { createStepCounter, TooManySteps } from "./stepCounter.js"
import { writtenPatterns } from "./writtenPatterns.js"

// Of the search for all the patterns of a workspace. That takes a few seconds,
// and is enough for ** in some 70,000 folders.
const MOST_STEPS = 10_000_000

// The folders of the packages in the workspace that has its root here, by
// the packages' names, and by undefined for those without one. Empty when no
// workspace has its root here.
export function workspaceMembers(root) {
  return Map.groupBy(memberFolders(root), folder => readManifest(folder)?.name)
}

export function isWorkspaceRoot(folder) {
  return workspacePatterns(folder).length > 0
}

// As npm reads the list: a later pattern can take away what an earlier one
// added, or add it again
function memberFolders(root) {
  const patterns = writtenPatterns(workspacePatterns(root))
  const members = new Map()
  let followed = 0
  try {
    const findFolders = createFolderFinder(root, createStepCounter(MOST_STEPS))
    for (const pattern of patterns) {
      follow(pattern, findFolders(pattern.written), members)
      followed++
    }
  } catch (error) {
    if (!(error instanceof TooManySteps)) throw error
  }
  warnOfLeftOut(
    root,
    patterns.filter(({ isTooLong }, index) => isTooLong || index >= followed)
  )
  return [...members.values()]
    .filter(folder => isFile(join(folder, "package.json")))
    .sort((a, b) => (shownPath(a) < shownPath(b) ? -1 : 1))
}

function follow({ isTakenAway }, folders, members) {
  for (const [realPath, folder] of folders) {
    if (isTakenAway) members.delete(realPath)
    else members.set(realPath, folder)
  }
}

function warnOfLeftOut(root, leftOut) {
  if (!leftOut.length) return
  const names = leftOut.map(({ pattern }) => shortened(pattern))
  output.error(
    "xray: warning: some patterns of the workspace in " +
      `${shownPath(root)} would take too long to look for, ` +
      `${LISTS_MAY_BE_SHORT}: ${listPlaces(names)}\n`
  )
}

function shortened(pattern) {
  return pattern.length > 80 ? `${pattern.slice(0, 80)}…` : pattern
}

// As npm does, takes \ for /
function workspacePatterns(root) {
  const { workspaces } = readManifest(root) ?? {}
  return [
    ...listed(readPnpmWorkspace(root)?.packages),
    ...listed(workspaces?.packages ?? workspaces),
    ...listed(readLernaConfig(root)?.packages)
  ].map(withSlashes)
}

function listed(patterns) {
  return Array.isArray(patterns) ? patterns.filter(isString) : []
}
