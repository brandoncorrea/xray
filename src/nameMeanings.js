import { createPackages } from "./packages.js"
import { firstFound } from "./readers.js"
import { comesWithRuntime, isAlias, splitSpecifier } from "./specifiers.js"

const NOWHERE = () => []

// Gives a function that tells what a name that is no path means, apart from
// any alias of a tsconfig: a # name of the package itself, or a package. The
// meaning has the place where its files are, the sources of those that a
// build writes, whether such a source is lost, and the problem if there
// turn out to be no files at all.
export function createNameMeanings({ moduleFiles, aliasPlace, isOurs }) {
  const { atFolder, atTarget, sourcesOf } = moduleFiles
  const packages = createPackages(isOurs)
  return meaningOf

  function meaningOf(name, importerFolder) {
    if (name.startsWith("#")) return meaningOfOwnName(name, importerFolder)
    if (comesWithRuntime(name)) return withoutFiles()
    return meaningInPackage(name, importerFolder)
  }

  // Which targets count depends on who runs the code, so a target that
  // names nothing is a problem only when no other names something
  function meaningOfOwnName(name, importerFolder) {
    const { folder, targets } = packages.ownTargets(name, importerFolder)
    if (!targets.length) return withoutFiles("unknown")
    return together(
      targets.map(target => {
        if (target.startsWith("./")) return meaningOfTarget(folder, target)
        return target.startsWith("#")
          ? withoutFiles("unknown")
          : meaningOfOtherName(target, importerFolder)
      })
    )
  }

  // To TypeScript that name can be an alias too
  function meaningOfOtherName(name, importerFolder) {
    const meaning = meaningOf(name, importerFolder)
    const places = [aliasPlace(name, importerFolder), meaning.place]
    return { ...meaning, place: reader => firstFound(places, reader) }
  }

  function meaningInPackage(specifier, importerFolder) {
    const { name, subpath } = splitSpecifier(specifier)
    const folders = packages.foldersOf(name, importerFolder)
    if (folders.length) {
      return together(folders.map(folder => meaningIn(folder, subpath)))
    }
    const isFromElsewhere =
      !isAlias(specifier) && packages.isInstalled(name, importerFolder)
    return withoutFiles(isFromElsewhere ? undefined : "unknown")
  }

  function meaningIn(folder, subpath) {
    const { targets, mainTargets } = packages.targetsOf(folder, subpath)
    const meanings = targets.map(target => meaningOfTarget(folder, target))
    if (!mainTargets) return together(meanings)
    const built = mainTargets.map(target => sourcesOf(folder, target))
    return together([
      ...meanings,
      {
        place: atFolder(folder),
        sources: built.flatMap(({ files }) => files),
        isLost: built.some(({ isLost }) => isLost),
        problem: "missing"
      }
    ])
  }

  function meaningOfTarget(folder, target) {
    const { files, isLost } = sourcesOf(folder, target)
    return {
      place: atTarget(folder, target),
      sources: files,
      isLost,
      problem: "missing"
    }
  }
}

function withoutFiles(problem) {
  return { place: NOWHERE, sources: [], isLost: false, problem }
}

function together(meanings) {
  return {
    place: reader => meanings.flatMap(({ place }) => place(reader)),
    sources: meanings.flatMap(({ sources }) => sources),
    isLost: meanings.some(({ isLost }) => isLost),
    problem: meanings.every(({ problem }) => problem)
      ? (meanings[0]?.problem ?? "missing")
      : undefined
  }
}
