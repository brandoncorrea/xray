import { extname, join, relative, resolve } from "node:path"

import { isFolder } from "./fileSystem.js"
import { isInside } from "./scanPaths.js"
import { isScript } from "./specifiers.js"

// Folders that hold what a build made, unless a tsconfig says so. The first
// three hold nothing else. Some packages have their sources in the others.
// A build that keeps the src folder has one in them.
const OUTPUT_FOLDERS =
  /^(?:(?:dist|build|out|lib|types|esm|cjs|es)(?:\/|$))+(?:src\/)?/
// More than any build adds to a name. Each is one more name to look for.
const MOST_ENDINGS = 9
const ONLY_OUTPUT = /^(?:dist|build|out)(?:\/|$)/

// For a path in a package, gives the paths of what it may be built from:
// lists of alternatives, the likeliest list first.
// isBuilt when a build must have written it, so that a source is missed.
export function sourcePathsOf(folder, path, configs) {
  return {
    paths: stemsIn(path).flatMap(it => sourceStems(folder, it, configs)),
    isBuilt: isScriptOrFolder(path) && isBuilt(folder, path, configs)
  }
}

// rules.global.min.js may be made from any of rules.global.min, rules.global
// and rules, with whatever extension a source has
function stemsIn(path, endingsLeft = MOST_ENDINGS) {
  const { length } = extname(path)
  return length && endingsLeft
    ? [path, ...stemsIn(path.slice(0, -length), endingsLeft - 1)]
    : [path]
}

function sourceStems(folder, stem, configs) {
  const rest = stem.replace(OUTPUT_FOLDERS, "")
  return [
    configs.flatMap(config => sourcesByConfig(join(folder, stem), config)),
    OUTPUT_FOLDERS.test(stem) ? [join(folder, "src", rest)] : [],
    ONLY_OUTPUT.test(stem) ? [join(folder, rest)] : []
  ]
}

// TypeScript writes outDir/a/b.js for rootDir/a/b.ts. Without rootDir, it is
// the folder that holds all the sources.
function sourcesByConfig(file, { folder, outputs, rootDir }) {
  const roots = rootDir ? [rootDir] : ["src", "."]
  return outputs
    .map(output => relative(resolve(folder, output), file))
    .filter(isInside)
    .flatMap(rest => roots.map(root => resolve(folder, root, rest)))
}

function isBuilt(folder, path, configs) {
  return (
    ONLY_OUTPUT.test(path) ||
    (OUTPUT_FOLDERS.test(path) && isFolder(join(folder, "src"))) ||
    configs.some(config => writes(config, folder, join(folder, path)))
  )
}

// Not so for a folder that holds the package, where TypeScript puts its
// output beside the sources
function writes({ folder: base, outputs }, folder, file) {
  return outputs
    .map(output => resolve(base, output))
    .some(
      output =>
        isInside(relative(output, file)) && !isInside(relative(output, folder))
    )
}

function isScriptOrFolder(path) {
  return isScript(path) || !extname(path)
}
