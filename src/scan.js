import { distinct } from "./distinct.js"
import { buildGraph } from "./graph.js"
import { remembering } from "./remembering.js"
import { typedFolder } from "./scanPaths.js"
import { warnOfNarrowScope } from "./scanScope.js"
import { warnOfShortfalls, warnOfUnreadFiles } from "./shortfalls.js"
import { createTestFinder, testFileMatcher } from "./testFiles.js"

export function scan(directory, options, config) {
  const merged = mergeOptions(directory, options, config)
  const graph = buildGraph(directory, merged)
  if (!options.filesOnly) {
    warnOfShortfalls(graph.shortfalls())
    warnOfUnreadFiles(graph.unreadByKind)
    warnOfNarrowScope(directory, merged.include)
  }
  return buildIndex(directory, graph, merged.testPatterns)
}

function mergeOptions(directory, options, config) {
  const tidy = folders => folders.map(folder => typedFolder(directory, folder))
  const include = tidy(
    options.include?.length ? options.include : config.include
  )
  return {
    ...config,
    // The folder scanned itself, as . or '', leaves nothing out
    include: include.includes("") ? [] : include,
    exclude: distinctConcat(tidy(config.exclude), tidy(options.exclude ?? []))
  }
}

function buildIndex(baseDir, graph, testPatterns) {
  const findTestFiles = createTestFinder(baseDir, testPatterns)
  const isTestFile = remembering(testFileMatcher(testPatterns))
  const testsOf = file =>
    distinctConcat(
      findTestFiles(file),
      graph.dependents(file).filter(isTestFile)
    ).sort()
  const index = {}
  for (const file of graph.files()) {
    index[file] = compileFileInfo(graph, testsOf, file)
  }
  return index
}

function compileFileInfo(graph, testsOf, file) {
  const { exports, reExports } = graph.fileExports(file)
  return {
    exports,
    reExports,
    dependencies: graph.dependencies(file),
    dependents: graph.dependents(file),
    tests: testsOf(file),
    lines: graph.lines(file)
  }
}

function distinctConcat(coll1, coll2) {
  return distinct([...coll1, ...coll2])
}
