import { createRequire } from 'node:module'
import { join } from 'node:path'
import { distinct } from './distinct.js'
import { readText } from './fileSystem.js'
import { isString } from './isString.js'
import output from './output.js'
import { shownPath } from './shownPath.js'

const require = createRequire(import.meta.url)

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies'
]

// Each of these names a file for one kind of reader, such as a type checker
// or a bundler
const MAIN_FIELDS =
  ['types', 'typings', 'main', 'module', 'browser', 'source']

const warnedOf = new Set()

// The folder's package.json, or undefined without a readable one
export function readManifest(folder) {
  return readSettings(join(folder, 'package.json'), JSON.parse)
}

// The same for lerna.json, which can list packages without a workspace
export function readLernaConfig(folder) {
  return readSettings(join(folder, 'lerna.json'), JSON.parse)
}

// The same for pnpm-workspace.yaml. Loading the parser takes as long as all
// the rest of xray, so it waits until there is such a file.
export function readPnpmWorkspace(folder) {
  return readSettings(join(folder, 'pnpm-workspace.yaml'),
    text => require('yaml').parse(text))
}

// What the manifest asks for by this name, such as '^1.0.0' or 'file:../b'
export function dependencyRange(manifest, name) {
  return DEPENDENCY_FIELDS
    .map(field => manifest[field]?.[name])
    .find(isString)
}

// The paths that the manifest has for the package as a whole
export function mainTargetsOf(manifest) {
  return distinct(MAIN_FIELDS
    .map(field => manifest[field])
    .filter(isNamed))
}

// The one of them that TypeScript reads
export function typedMainOf({ typings, types, main }) {
  return [typings, types, main].find(isNamed)
}

// Whether the value of such a field is a path. To all who read one, an empty
// field is as good as none.
export function isNamed(path) {
  return isString(path) && path !== ''
}

function readSettings(path, parse) {
  try {
    return parse(readText(path))
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR')
      warnOnce(path, error)
  }
}

// The YAML parser goes on to draw the place under its first line
function warnOnce(path, { message }) {
  if (warnedOf.has(path)) return
  warnedOf.add(path)
  const [reason] = message.split('\n')
  output.error(`xray: warning: failed to read ${shownPath(path)}: ${reason.replace(/:$/, '')}\n`)
}
