import { readdirSync } from "node:fs"
import { join, sep } from "node:path"

import { isFolder, realPath } from "./fileSystem.js"
import { charactersOf } from "./namePatterns.js"
import { remembering } from "./remembering.js"

const IGNORES_CASE = sep === "\\" || process.platform === "darwin"

// To ask the disk takes as long as some hundred looks at a character
const STEPS_TO_ASK = 100

// A path gets longer each time that a pattern goes through a link to a folder
// above it, and so does the time to put it together
const CHARACTERS_JOINED_IN_A_STEP = 10

// Names that a disk may take for the same one give the same here. Whether it
// does is for the disk to say, and not for the system: either can be mounted.
export function alikeName(name) {
  return name.normalize().toUpperCase()
}

// Gives a function that finds a folder by its path. It has
//   path, real      as it was reached, and without links in it
//   above()         the folder it is in
//   subfolders()    those in it that are no link, each with its name, the
//                   characters of that, and isShown
//   alikeNames()    those of subfolders and links, by alikeName, or undefined
//                   when the disk gives no list
//   named(name)     the folder or link to one of that name, or undefined
// Nothing in node_modules is there. The disk is asked once for all that is in
// a folder, whatever links lead to it.
export function createFolders(onStep) {
  const contentOf = remembering(path => readContent(path, onStep))
  const known = new Map()
  return folderAt

  function pathOf(folder, name) {
    onStep(Math.ceil(folder.length / CHARACTERS_JOINED_IN_A_STEP))
    return join(folder, name)
  }

  function folderAt(path, real) {
    if (!known.has(path)) {
      if (!real) onStep(STEPS_TO_ASK)
      known.set(path, createFolder(path, real ?? realPath(path)))
    }
    return known.get(path)
  }

  // A folder that is no link has the real path of the one it is in, and its
  // name. To ask the disk goes through the whole path for each.
  function createFolder(path, real) {
    const subfolderNamed = remembering(name =>
      folderAt(pathOf(path, name), pathOf(real, name))
    )
    return {
      path,
      real,
      above: () => folderAt(pathOf(path, "..")),
      subfolders: () => contentOf(real).subfolders.values(),
      alikeNames: () => contentOf(real).alikeNames,
      named(name) {
        const { subfolders, realPathOf } = contentOf(real)
        if (subfolders.has(name)) return subfolderNamed(name)
        const target = realPathOf(name)
        return target && folderAt(pathOf(path, name), target)
      }
    }
  }
}

function readContent(path, onStep) {
  onStep(STEPS_TO_ASK)
  const entries = entriesIn(path)?.filter(({ name }) => !isInstalled(name))
  const subfolders = entries?.filter(entry => entry.isDirectory()) ?? []
  const links = entries?.filter(entry => entry.isSymbolicLink())
  if (entries) onStep(entries.length)
  // Each of these characters is kept, to compare it with patterns
  for (const { name } of subfolders) onStep(name.length)
  return {
    subfolders: new Map(
      subfolders.map(({ name }) => [
        name,
        {
          name,
          characters: charactersOf(name, { ignoresCase: IGNORES_CASE }),
          isShown: !name.startsWith(".")
        }
      ])
    ),
    alikeNames:
      links &&
      new Set([...subfolders, ...links].map(({ name }) => alikeName(name))),
    // Of a link, or of a name that the disk takes for another
    realPathOf: remembering(name => {
      if (isInstalled(name)) return undefined
      onStep(STEPS_TO_ASK)
      const inner = join(path, name)
      return isFolder(inner) ? realPath(inner) : undefined
    })
  }
}

function entriesIn(path) {
  try {
    return readdirSync(path, { withFileTypes: true })
  } catch {
    return undefined
  }
}

function isInstalled(name) {
  return (IGNORES_CASE ? name.toLowerCase() : name) === "node_modules"
}
