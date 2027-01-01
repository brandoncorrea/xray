import { createScanPaths, withSlashes } from "./scanPaths.js"

// The index's own path for a file that is named by any path to it: from the
// folder scanned, or absolute, through links or not, with / or \. Undefined
// when the index has no such file.
export function findScannedFile(path, directory, index) {
  const isScanned = scanPath => Object.hasOwn(index, scanPath)
  const toScanPaths = createScanPaths(directory, isScanned)
  return [path, withSlashes(path)].flatMap(toScanPaths).find(isScanned)
}
