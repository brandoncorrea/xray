import { readdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { foldersUpFrom, isFile } from "./fileSystem.js"
import { remembering } from "./remembering.js"
import { readConfig } from "./tsconfigFile.js"

const CONFIG_NAMES = ["tsconfig.json", "jsconfig.json"]
const ANY_TSCONFIG = /^tsconfig.*\.json$/

// Finds and reads the TypeScript configs that hold for a folder. It keeps
// what it has read, so one serves one scan.
export function createTsconfigs() {
  const cache = new Map()
  const configAt = remembering(path => readConfig(path, cache))

  return {
    // The config whose aliases hold in the folder, with those beside it
    // that it refers to: tsconfig.json often only lists tsconfig.app.json
    // and tsconfig.node.json, which have the options
    around: remembering(folder => {
      const path = nearestConfig(folder)
      const config = path && configAt(path)
      return config ? [config, ...referencesBeside(config).map(configAt)] : []
    }),

    // Every config a build of the package in the folder may use
    inPackage: remembering(folder =>
      namesIn(folder)
        .filter(name => ANY_TSCONFIG.test(name))
        .map(name => configAt(join(folder, name)))
    )
  }
}

function nearestConfig(folder) {
  return foldersUpFrom(folder)
    .flatMap(parent => CONFIG_NAMES.map(name => join(parent, name)))
    .find(isFile)
}

function referencesBeside({ folder, references }) {
  return references
    .map(path => resolve(folder, path))
    .filter(path => dirname(path) === folder && isFile(path))
}

function namesIn(folder) {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}
