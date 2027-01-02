import { createOwnCheck } from "./fileSystem.js"
import { createModuleFiles } from "./moduleFiles.js"
import { createNameMeanings } from "./nameMeanings.js"
import { filesForReaders, firstFound } from "./readers.js"
import { remembering } from "./remembering.js"
import { pathGiven, readingsOf } from "./specifiers.js"
import { createTsconfigs } from "./tsconfigs.js"

// Gives a function that finds the files a specifier names, some of them
// perhaps twice. The problem, if any, is that it names no file ('missing'),
// that xray cannot tell what it means ('unknown'), or that it names a file
// that a build writes, and xray cannot find from what ('built'). It keeps
// what it has found, since the files of a folder often import the same.
export function createImportLocator() {
  const tsconfigs = createTsconfigs()
  const moduleFiles = createModuleFiles(tsconfigs)
  const { atPath } = moduleFiles
  const isOurs = createOwnCheck()
  const meaningOf = createNameMeanings({ moduleFiles, aliasPlace, isOurs })
  const locatorFor = remembering(importerFolder =>
    remembering(specifier => locateImport(specifier, importerFolder))
  )
  return (specifier, importerFolder) => locatorFor(importerFolder)(specifier)

  function locateImport(specifier, importerFolder) {
    const readings = readingsOf(specifier).map(reading =>
      locate(reading, importerFolder)
    )
    const found = readings.filter(({ isFound }) => isFound)
    const [asWritten] = readings
    const { problem } = found[0] ?? asWritten
    const files = found.length ? found.flatMap(it => it.files) : asWritten.files
    return { files, problem }
  }

  function locate(specifier, importerFolder) {
    const path = pathGiven(specifier, importerFolder)
    return path === undefined
      ? locateName(specifier, importerFolder)
      : locatePath(path)
  }

  // A path that names no file is still listed, as it is written
  function locatePath(path) {
    const files = filesForReaders([atPath(path)])
    return files.length
      ? { files, isFound: true }
      : { files: [path], problem: "missing" }
  }

  // An alias of a tsconfig goes before a # name of the package itself, and
  // before a package. Node knows of no alias, so to Node it is the latter.
  function locateName(specifier, importerFolder) {
    const atAlias = aliasPlace(specifier, importerFolder)
    const { place, sources, isLost, problem } = meaningOf(
      specifier,
      importerFolder
    )
    const aliased = filesForReaders([atAlias])
    const found = [...filesForReaders([atAlias, place]), ...sources]
    if (!found.length) return { files: [], problem }
    return {
      files: found.filter(file => isOurs(file, importerFolder)),
      problem: isLost && !aliased.length ? "built" : undefined,
      isFound: true
    }
  }

  function aliasPlace(specifier, importerFolder) {
    const alternatives = tsconfigs
      .around(importerFolder)
      .map(({ pathsFor }) => pathsFor(specifier).map(atPath))
    return reader =>
      reader.knowsNoAliases
        ? []
        : alternatives.flatMap(places => firstFound(places, reader))
  }
}
