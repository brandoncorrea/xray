import { join, resolve } from "node:path"

import { foldersUpFrom, isFolder, realPath } from "./fileSystem.js"
import { dependencyRange, mainTargetsOf, readManifest } from "./manifest.js"
import { exportTargets, importTargets } from "./packageExports.js"
import { remembering } from "./remembering.js"
import { pathGiven } from "./specifiers.js"
import { typesVersionTargets } from "./typesVersions.js"
import { workspaceMembers } from "./workspace.js"

// Finds packages by the name an import gives them, and what a path in one
// stands for. isOurs is a check that createOwnCheck gives. It keeps what it
// has read, so one serves one scan.
export function createPackages(isOurs) {
  const manifestOf = remembering(readManifest)
  const membersOf = remembering(workspaceMembers)

  return {
    foldersOf,

    // What a subpath such as '.' or './rules' stands for in the package: the
    // paths in it that `exports` or `typesVersions` give, and for '.' in one
    // without exports its main files as well
    targetsOf(folder, subpath) {
      const manifest = manifestOf(folder) ?? {}
      const typed = typesVersionTargets(manifest, subpath)
      if (manifest.exports) {
        return {
          targets: [...typed, ...exportTargets(manifest.exports, subpath)]
        }
      }
      return subpath === "."
        ? { targets: typed, mainTargets: mainTargetsOf(manifest) }
        : { targets: [...typed, subpath] }
    },

    // What the package that holds the importer gives for a # name, as paths
    // from its folder or as names of packages
    ownTargets(name, importerFolder) {
      const folder = foldersUpFrom(importerFolder).find(manifestOf)
      const targets = folder
        ? importTargets(manifestOf(folder).imports, name)
        : []
      return { folder, targets }
    },

    // Whether the name is known to be that of a package from elsewhere
    isInstalled(name, importerFolder) {
      const folders = foldersUpFrom(importerFolder)
      const manifests = folders.map(manifestOf).filter(Boolean)
      return (
        !manifests.length ||
        manifests.some(manifest => asksForPackage(manifest, name)) ||
        folders.some(folder => isFolder(join(folder, "node_modules", name)))
      )
    }
  }

  // The folders of this project that a package of this name may be in. Looks
  // from the importer up, as Node does, and takes all that the nearest folder
  // gives: two packages of a workspace can have one name.
  function foldersOf(name, importerFolder) {
    const folders = foldersUpFrom(importerFolder)
    const ownFolder = folders.find(manifestOf)
    if (ownFolder && manifestOf(ownFolder).name === name) return [ownFolder]
    for (const folder of folders) {
      const found = foldersFrom(folder, name, folders)
      if (found.length) return found
    }
    return []
  }

  // What is installed there goes first, as it does for Node. Before an
  // install, the dependencies and the workspace say what it will be.
  function foldersFrom(folder, name, foldersUp) {
    const installed = join(folder, "node_modules", name)
    if (isOurs(installed, folder)) return [realPath(installed)]
    const asked = foldersAskedFor(folder, name, foldersUp)
    return asked.length ? asked : (membersOf(folder).get(name) ?? [])
  }

  // A dependency such as "file:../shared" needs no workspace, and one such
  // as "workspace:@shop/shared@*" gives a package of it another name
  function foldersAskedFor(folder, name, foldersUp) {
    const range = dependencyRange(manifestOf(folder) ?? {}, name)
    if (range === undefined) return []
    const path = folderIn(range, folder)
    if (path) return [path].filter(isFolder)
    const alias = range.match(/^(?:workspace|npm):(.+)@/)?.[1]
    if (!alias) return []
    return foldersUp.map(it => membersOf(it).get(alias)).find(Boolean) ?? []
  }
}

// The folder that a dependency names, with or without a protocol before it
function folderIn(range, folder) {
  const [protocol] = range.split(":")
  const path = range.slice(protocol.length + 1)
  if (["file", "link", "portal"].includes(protocol)) {
    return resolve(folder, path)
  }
  return pathGiven(protocol === "workspace" ? path : range, folder)
}

// A types package stands for one without types of its own
function asksForPackage(manifest, name) {
  const typesName = `@types/${name.replace("@", "").replace("/", "__")}`
  const range =
    dependencyRange(manifest, name) ?? dependencyRange(manifest, typesName)
  return range !== undefined && !range.startsWith("workspace:")
}
