import { extname } from "node:path"

import { distinct } from "./distinct.js"
import { mainTargetsOf, typedMainOf } from "./manifest.js"
import { isDeclaration, isTypeScriptSource } from "./specifiers.js"

// TypeScript takes the extension of a script for a hint: whatever it is, it
// looks for the source first, then for a declaration, then for JavaScript
const FAMILIES = [
  {
    of: [".js", ".ts", ".d.ts"],
    types: [".ts", ".tsx", ".d.ts"],
    scripts: [".js", ".jsx"]
  },
  {
    of: [".jsx", ".tsx"],
    types: [".tsx", ".ts", ".d.ts"],
    scripts: [".jsx", ".js"]
  },
  {
    of: [".mjs", ".mts", ".d.mts"],
    types: [".mts", ".d.mts"],
    scripts: [".mjs"]
  },
  {
    of: [".cjs", ".cts", ".d.cts"],
    types: [".cts", ".d.cts"],
    scripts: [".cjs"]
  }
]

// Those who read an import, and find a file for it each in their own way:
// - takesAsIs: whether a path may be the very name of a file
// - replaces: the extensions to try in place of the one the path has
// - adds: the extensions to try after the path as it is
// - addsAll: whether each of those counts, and not only the first that is there
// - passesFolders: whether a path cannot be a folder
// - dropsLastSlash: whether a main file ./x/ can be the file ./x.js, and not
//   only a folder
// - knowsNoAliases: whether the paths of a tsconfig mean nothing to it
// - mainsIn: what a package.json has as its main file, by the fields read
// Which of them reads a project, xray cannot tell. So a path names every
// file that any of them finds, and each of them looks as it really does.

const TYPESCRIPT = {
  replaces: extension => [...typesFor(extension), ...scriptsFor(extension)],
  adds: [".ts", ".tsx", ".d.ts", ".js", ".jsx"],
  mainsIn: manifest => [typedMainOf(manifest)]
}

// For packages, and by some settings for paths, it looks in all places for
// types before it looks for JavaScript in any
const TYPESCRIPT_FOR_TYPES = {
  ...TYPESCRIPT,
  replaces: typesFor,
  adds: [".ts", ".tsx", ".d.ts"]
}
const TYPESCRIPT_FOR_JAVASCRIPT = {
  replaces: scriptsFor,
  adds: [".js", ".jsx"],
  mainsIn: ({ main }) => [main]
}

// In an ES module, with moduleResolution nodenext, a path has to be in full
const inFull = reader => ({ ...reader, adds: [], passesFolders: true })

const NODE = {
  takesAsIs: true,
  replaces: () => [],
  adds: [".js", ".json"],
  dropsLastSlash: true,
  knowsNoAliases: true,
  mainsIn: ({ main }) => [main]
}

// Their settings say which extension goes first, so here they all do
const BUNDLERS = {
  takesAsIs: true,
  replaces: typesFor,
  adds: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".json"],
  addsAll: true,
  dropsLastSlash: true,
  mainsIn: mainTargetsOf
}

const TYPESCRIPTS = [
  TYPESCRIPT,
  TYPESCRIPT_FOR_TYPES,
  TYPESCRIPT_FOR_JAVASCRIPT
]
const READERS = [...TYPESCRIPTS, ...TYPESCRIPTS.map(inFull), NODE, BUNDLERS]

// A place is a function that gives the files a reader finds in it. Each
// reader takes what the first place has for it, and looks no further.
export function filesForReaders(places) {
  return distinct(READERS.flatMap(reader => firstFound(places, reader)))
}

export function firstFound(places, reader) {
  for (const place of places) {
    const files = place(reader)
    if (files.length) return files
  }
  return []
}

// The files the reader takes a path for, when it is not for a folder
export function filesAt(path, reader, isFile) {
  // Nobody takes a .ts that is there for anything else
  if ((reader.takesAsIs || isTypeScriptSource(path)) && isFile(path)) {
    return [path]
  }
  const extension = extensionOf(path)
  const replaced =
    extension &&
    reader
      .replaces(extension)
      .map(it => path.slice(0, path.length - extension.length) + it)
      .find(isFile)
  if (replaced) return [replaced]
  const added = reader.adds.map(it => path + it).filter(isFile)
  return reader.addsAll ? added : added.slice(0, 1)
}

function extensionOf(path) {
  const end = extname(path)
  return isDeclaration(path) ? `.d${end}` : end
}

// A file of any other kind can have a declaration, such as x.d.css.ts
function typesFor(extension) {
  const family = familyOf(extension)
  return family ? family.types : [`.d${extension}.ts`]
}

function scriptsFor(extension) {
  const family = familyOf(extension)
  return family ? family.scripts : []
}

function familyOf(extension) {
  return FAMILIES.find(({ of }) => of.includes(extension))
}
