import { join, posix, resolve } from "node:path"

import { sourcePathsOf } from "./buildOutput.js"
import { isFile } from "./fileSystem.js"
import { isNamed, readManifest } from "./manifest.js"
import { filesAt, filesForReaders, firstFound } from "./readers.js"
import { remembering } from "./remembering.js"
import { isDeclaration, isTypeScriptSource } from "./specifiers.js"

// Finds the files that paths name, each as a place where a reader can look.
// The configs tell which source a built file has. It keeps what it has
// found, so one serves one scan.
export function createModuleFiles(tsconfigs) {
  const isThere = remembering(isFile)
  const manifestOf = remembering(readManifest)

  return { atPath, atFolder, atTarget, sourcesOf }

  // The files a path in an import names. ./x may be a file or a folder, and
  // ./x/ is always a folder.
  function atPath(path) {
    const inFolder = reader =>
      reader.passesFolders ? [] : atFolder(path)(reader)
    const places = /[\\/]$/.test(path) ? [inFolder] : [at(path), inFolder]
    return reader => firstFound(places, reader)
  }

  // The files a folder stands for, as a package without exports does
  function atFolder(folder) {
    const manifest = manifestOf(folder) ?? {}
    const atMain = reader =>
      reader
        .mainsIn(manifest)
        .filter(isNamed)
        .flatMap(target => atTarget(folder, target)(reader))
    const atIndex = [at(join(folder, "index")), at(join(folder, "index.js"))]
    return reader => firstFound([atMain, ...atIndex], reader)
  }

  // The files a package.json means by a path in it
  function atTarget(folder, target) {
    const path = resolve(folder, target)
    const inFolder = at(join(path, "index"))
    const places = [at(path), inFolder]
    return reader =>
      target.endsWith("/") && !reader.dropsLastSlash
        ? inFolder(reader)
        : firstFound(places, reader)
  }

  // What the file at that path is built from, for whoever imports
  // ./dist/rules.js uses ./src/rules.ts as well. Says when there must be
  // a source and it is not found.
  function sourcesOf(folder, target) {
    const { paths, isBuilt } = sourcePathsOf(
      folder,
      posix.normalize(target),
      tsconfigs.inPackage(folder)
    )
    for (const alternatives of paths) {
      const files = alternatives
        .flatMap(path => filesForReaders([atTarget(path, ".")]))
        .filter(file => isDeclaration(target) || !isDeclaration(file))
      if (files.length) return { files, isLost: false }
    }
    const isSource = () =>
      filesForReaders([atTarget(folder, target)]).some(isTypeScriptSource)
    return { files: [], isLost: isBuilt && !isSource() }
  }

  function at(path) {
    return reader => filesAt(path, reader, isThere)
  }
}
