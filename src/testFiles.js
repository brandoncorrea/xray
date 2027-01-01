import { basename, extname, join } from "node:path"

import { writtenOut } from "./braceLists.js"
import { isFile, isFolder } from "./fileSystem.js"
import { remembering } from "./remembering.js"
import { fits } from "./sequenceMatching.js"

const MOST_PATTERNS = 1000
const ANY_SCRIPT = "{js,jsx,mjs,cjs,ts,tsx,mts,cts}"

export const DEFAULT_TEST_PATTERNS = [
  `tests/**/*.{test,spec}.${ANY_SCRIPT}`,
  `test/**/*.{test,spec}.${ANY_SCRIPT}`,
  `**/*.{test,spec}.${ANY_SCRIPT}`,
  `**/__tests__/*.${ANY_SCRIPT}`,
  `spec/**/*.${ANY_SCRIPT}`
]

// Gives a function that finds the tests that belong to a file by their
// names. It keeps which folders are there, so one serves one scan. The lists
// in the patterns are written out before the file's name and folder go in:
// a name can have braces too, and there they are no list.
export function createTestFinder(projectRoot, testPatterns) {
  const patterns = withoutBraces(testPatterns)
  const isThere = remembering(folder => isFolder(join(projectRoot, folder)))

  return function findTestFiles(sourceFile) {
    const sourceName = basename(sourceFile, extname(sourceFile))
    const folders = foldersHolding(sourceFile)
    const candidates = new Set(
      patterns
        .flatMap(pattern => placePattern(pattern, folders, isThere))
        .map(pattern => withSourceName(pattern, sourceName))
    )
    candidates.delete(sourceFile)

    return [...candidates]
      .filter(candidate => isFile(join(projectRoot, candidate)))
      .sort()
  }
}

// Gives a function that tells whether a file is a test by its path. A
// pattern such as tests/**/*.js holds for the tests folder of any folder,
// but not for one within src, which is part of the program.
export function testFileMatcher(testPatterns) {
  const patterns = withoutBraces(testPatterns).map(pattern => [
    ...(isMirrored(pattern) ? [anyNumberOf(({ name }) => name !== "src")] : []),
    ...pathElements(pattern)
  ])
  return file => {
    const names = file.split("/").map(name => ({ name, characters: [...name] }))
    return patterns.some(pattern => fits(pattern, names))
  }
}

function withoutBraces(testPatterns) {
  return (testPatterns || DEFAULT_TEST_PATTERNS).flatMap(pattern => {
    // One name in braces stands for that name here, as {js} does
    const lists = pattern.replace(/\{([^{},]+)\}/g, "$1")
    const written = writtenOut(lists)
      .take(MOST_PATTERNS + 1)
      .toArray()
    if (written.length > MOST_PATTERNS) {
      throw new Error(
        `The test pattern ${pattern} stands for more than ` +
          `${MOST_PATTERNS} patterns. Write fewer lists in braces.`
      )
    }
    return written
  })
}

// For a path, whose items are its names. ** is any number of folders, so at the
// end, where the file's name is, it is as good as *.
function pathElements(pattern) {
  const parts = pattern.split("/")
  return parts.map((part, index) =>
    part === "**" && index < parts.length - 1
      ? anyNumberOf(() => true)
      : nameElement(part)
  )
}

// All but * is text here: a folder can be called [id] or (group)
function nameElement(part) {
  if (!part.includes("*")) return { takes: ({ name }) => name === part }
  const pattern = [...part].map(character =>
    character === "*"
      ? anyNumberOf(() => true)
      : { takes: it => it === character }
  )
  return { takes: ({ characters }) => fits(pattern, characters) }
}

function anyNumberOf(takes) {
  return { takes, isMany: true }
}

// From the root, which is '', to the folder the file is in
function foldersHolding(file) {
  const names = file.split("/").slice(0, -1)
  return [
    "",
    ...names.map((_, index) => `${names.slice(0, index + 1).join("/")}/`)
  ]
}

function withSourceName(resolvedPattern, sourceName) {
  // Replace the first * in the filename with the source name
  const segments = resolvedPattern.split("/")
  const lastIdx = segments.length - 1
  segments[lastIdx] = segments[lastIdx].replace("*", () => sourceName)
  return segments.join("/")
}

// A pattern that starts with **/ is for tests beside the file. One that has
// a folder first, as in tests/**/, is for tests that mirror the files, and
// that folder may be in any folder that holds the file.
function placePattern(pattern, folders, isThere) {
  const [prefix, ...rest] = pattern.split("**/")
  const suffix = rest.join("")
  const sourceFolder = folders.at(-1)
  if (!rest.length) return [pattern]
  if (!isMirrored(pattern)) return [sourceFolder + suffix]
  // Most folders have no tests folder. Without this filter, each file that a
  // pattern can name would be looked for in all of them, and not be found.
  return folders
    .filter(folder => isThere(folder + prefix))
    .map(folder => {
      const mirrored = sourceFolder.slice(folder.length).replace(/^src\//, "")
      return folder + prefix + mirrored + suffix
    })
}

function isMirrored(pattern) {
  return pattern.includes("**/") && !pattern.startsWith("**/")
}
