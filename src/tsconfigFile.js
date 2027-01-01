import { basename, dirname } from "node:path"

import { createPathsMatcher, parseTsconfig } from "get-tsconfig"

import { readText } from "./fileSystem.js"
import { isString } from "./isString.js"
import { parseJsonWithComments } from "./jsonWithComments.js"
import output from "./output.js"
import { shownPath } from "./shownPath.js"
import { cacheForOneConfig } from "./tsconfigCache.js"

const NO_ALIASES = () => []
const PATH_OPTIONS = ["rootDir", "outDir", "declarationDir"]

// Reads one config with what it extends. A config that cannot be read in full
// gets a warning, and gives what it can.
export function readConfig(path, cache) {
  try {
    return describeConfig(path, parseTsconfig(path, cacheForOneConfig(cache)))
  } catch (error) {
    warn(
      path,
      error,
      `xray reads only the options in ${basename(path)} itself.`
    )
    return describeConfig(path, ownOptions(path))
  }
}

// xray reads projects whose packages are not installed, and there a config
// that extends one of them cannot be read in full
function ownOptions(path) {
  try {
    return parseJsonWithComments(readText(path))
  } catch {
    return {}
  }
}

// Takes from the config what is as it should be, and says what is not
function describeConfig(path, config) {
  const options = config.compilerOptions ?? {}
  const references = [config.references ?? []].flat().map(it => it?.path)
  const odd = [
    ...(references.every(isString) ? [] : ["references"]),
    ...PATH_OPTIONS.filter(name => !isString(options[name] ?? ""))
  ]
  if (odd.length) {
    output.error(
      `xray: warning: ${shownPath(path)}: what it has as ` +
        `${odd.join(", ")} is no path. xray leaves that out.\n`
    )
  }
  const [rootDir, ...outputs] = PATH_OPTIONS.map(name =>
    isString(options[name]) ? options[name] : undefined
  )
  return {
    folder: dirname(path),
    rootDir,
    outputs: outputs.filter(Boolean),
    references: references.filter(isString),
    // Every path an alias may stand for, the first to try first
    pathsFor: aliasesIn(path, config)
  }
}

function aliasesIn(path, config) {
  try {
    return createPathsMatcher({ path, config }) ?? NO_ALIASES
  } catch (error) {
    warn(path, error, "xray follows none of its aliases.")
    return NO_ALIASES
  }
}

function warn(path, { message }, consequence) {
  output.error(`xray: warning: ${shownPath(path)}: ${message} ${consequence}\n`)
}
