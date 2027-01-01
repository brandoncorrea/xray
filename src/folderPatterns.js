import { createFolders } from "./folders.js"
import { placesIn } from "./patternTree.js"

// Each is kept until the end, and that takes memory as well
const STEPS_TO_MEET = 5

// Gives a function that finds the folders which any of some patterns such as
// packages/** stand for, seen from the root: a Map with their paths, by their
// real paths. ** is any number of folders, and neither it nor * finds a hidden
// folder or a link. Nothing in node_modules is found. Lists in braces have to
// be written out before.
//
// All the patterns go through the folders together. A folder is at a place in
// them once, whatever links or patterns lead there, and onStep is called for
// each such meeting, and for all else that is done in it.
export function createFolderFinder(root, onStep = () => {}) {
  const folderAt = createFolders(onStep)

  return patterns => {
    const found = new Map()
    const meetings = []
    meet(folderAt(root), placesIn(patterns, onStep))
    // Goes on to those that are added on the way
    for (const { folder, place } of meetings) {
      if (place.above) meet(folder.above(), place.above)
      if (place.deeper) meet(folder, place.deeper)
      meetNamed(folder, place)
      meetSubfolders(folder, place)
    }
    return found

    function meet(folder, place) {
      onStep()
      if (place.met.has(folder.real)) return
      onStep(STEPS_TO_MEET)
      place.met.add(folder.real)
      meetings.push({ folder, place })
      if (place.isEnd && !found.has(folder.real)) {
        found.set(folder.real, folder.path)
      }
    }

    // Looks only for names that the folder may have. That takes as many steps
    // as there are names in it or in the patterns, whichever are fewer.
    function meetNamed(folder, { named }) {
      if (!named.size) return
      const names = folder.alikeNames() ?? new Set(named.keys())
      onStep(Math.min(names.size, named.size))
      for (const alike of names.intersection(named)) {
        for (const { name, place } of named.get(alike)) {
          onStep()
          const subfolder = folder.named(name)
          if (subfolder) meet(subfolder, place)
        }
      }
    }

    function meetSubfolders(folder, place) {
      if (!place.isDeep && !place.fitting.length) return
      for (const { name, characters, isShown } of folder.subfolders()) {
        onStep()
        if (place.isDeep && isShown) meet(folder.named(name), place)
        for (const { fits, place: next } of place.fitting) {
          if (fits(characters, onStep)) meet(folder.named(name), next)
        }
      }
    }
  }
}
