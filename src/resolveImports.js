import { dirname, join } from "node:path"

import { distinct } from "./distinct.js"
import { isFile } from "./fileSystem.js"
import { createImportLocator } from "./locateImport.js"
import { remembering } from "./remembering.js"
import { createScanPaths, isInside } from "./scanPaths.js"
import { isScript } from "./specifiers.js"

// Gives a function that finds the files a file imports, with a problem for
// each import that may leave the lists short: one outside the scan, or one
// of the kinds that locateImport has.
export function createImportResolver(baseDir, isScanned) {
  const locateImport = createImportLocator()
  const toScanPaths = remembering(createScanPaths(baseDir, isScanned))

  return function resolveImports({ imports, scriptUrls }, importer) {
    const importerFolder = dirname(importer)
    const targets = []
    const problems = []
    const locations = [
      ...distinct(imports).map(specifier => ({
        specifier,
        ...locateImport(specifier, importerFolder)
      })),
      ...distinct(scriptUrls).map(specifier => ({
        specifier,
        files: scriptsAt(join(importerFolder, specifier))
      }))
    ]
    for (const { specifier, files, problem } of locations) {
      const named = files.flatMap(toScanPaths)
      targets.push(...named.filter(isInside))
      if (problem) problems.push({ kind: problem, specifier })
      // A file that is not there is nowhere, wherever its path leads
      if (problem !== "missing" && !named.every(isInside)) {
        problems.push({ kind: "outside", specifier })
      }
    }
    return { targets: distinct(targets), problems }
  }
}

// A URL can also name a folder, data, or a file still to be written, none
// of which is a module
function scriptsAt(path) {
  return isScript(path) && isFile(path) ? [path] : []
}
