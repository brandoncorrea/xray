import { join } from "node:path"

import { countByKind, discoverFiles } from "./discoverFiles.js"
import output from "./output.js"
import { createFileAnalyzer } from "./parser.js"
import { createImportResolver } from "./resolveImports.js"
import { LISTS_MAY_BE_SHORT } from "./shortfalls.js"

export function buildGraph(baseDir, config) {
  const { files, others } = discoverFiles(baseDir, config)
  const graph = compileSources(baseDir, files)
  const unread = files.filter(file => graph[file].isUnread)
  return {
    ...wrapGraph(graph),
    unreadByKind: countByKind([...others, ...unread])
  }
}

function compileSources(baseDir, files) {
  const scanned = new Set(files)
  const resolveImports = createImportResolver(baseDir, scanPath =>
    scanned.has(scanPath)
  )
  const analyzeFile = createFileAnalyzer()
  const graph = {}
  for (const file of files) {
    graph[file] = compileSource(baseDir, file, { analyzeFile, resolveImports })
  }
  return graph
}

function compileSource(baseDir, file, { analyzeFile, resolveImports }) {
  const absPath = join(baseDir, file)
  const { exports, reExports, lines, isUnread, computedImports, ...named } =
    analyzeFile(absPath)
  const { targets, problems } = follow(
    () => resolveImports(named, absPath),
    file
  )
  return {
    isUnread,
    imports: targets,
    exports,
    reExports,
    lines,
    shortfalls: [
      ...computedImports.map(line => ({
        kind: "computed",
        file,
        place: `${file}:${line}`
      })),
      ...problems.map(({ kind, specifier }) => ({
        kind,
        file,
        place: `${specifier} in ${file}`
      }))
    ]
  }
}

// A failure here is a bug in xray. It is told, and leaves the lists of this
// file short, so that no file ends a scan.
function follow(resolve, file) {
  try {
    return resolve()
  } catch ({ message }) {
    output.error(
      `xray: warning: cannot follow the imports of ${file}, ` +
        `${LISTS_MAY_BE_SHORT}: ${message}\n`
    )
    return { targets: [], problems: [] }
  }
}

function wrapGraph(graph) {
  const keys = Object.keys(graph)
  const reverseMap = buildReverseMap(keys, graph)
  return {
    files: () => keys,
    dependencies: file => graph[file].imports,
    dependents: file => reverseMap.get(file) ?? [],
    fileExports: file => ({
      exports: graph[file].exports,
      reExports: graph[file].reExports
    }),
    lines: file => graph[file].lines,
    shortfalls: () => keys.flatMap(file => graph[file].shortfalls)
  }
}

function buildReverseMap(keys, graph) {
  const reverse = new Map()
  for (const file of keys) {
    for (const dep of graph[file].imports) {
      if (!reverse.has(dep)) reverse.set(dep, [])
      reverse.get(dep).push(file)
    }
  }
  return reverse
}
