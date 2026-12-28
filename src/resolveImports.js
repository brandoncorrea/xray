import { statSync } from 'node:fs'
import { dirname, extname, join, normalize, relative } from 'node:path'
import { distinct } from './distinct.js'

// TypeScript reads ./x.js as its source ./x.ts, and adds extensions to ./x
const TYPESCRIPT_SOURCES_BY_EXTENSION = {
  '.js': ['.ts', '.tsx', '.d.ts'],
  '.jsx': ['.tsx', '.ts', '.d.ts'],
  '.mjs': ['.mts', '.d.mts'],
  '.cjs': ['.cts', '.d.cts']
}
const TYPESCRIPT_EXTENSIONS = ['.ts', '.tsx', '.d.ts']

export function resolveImports(rawImports, absPath, baseDir) {
  const relDir = relative(baseDir, dirname(absPath))
  const targets = rawImports
    .filter(imp => imp.startsWith('.'))
    .map(imp => normalize(join(relDir, imp)).replaceAll('\\', '/'))
    .filter(resolved => !resolved.startsWith('..'))
    .map(resolved => resolveTypescriptSource(baseDir, resolved))
  return distinct(targets)
}

function resolveTypescriptSource(baseDir, path) {
  if (isFile(join(baseDir, path))) return path
  return typescriptCandidates(path)
    .find(candidate => isFile(join(baseDir, candidate))) || path
}

function typescriptCandidates(path) {
  const extension = extname(path)
  const sources = TYPESCRIPT_SOURCES_BY_EXTENSION[extension]
  if (!sources)
    return TYPESCRIPT_EXTENSIONS.map(added => path + added)
  const stem = path.slice(0, -extension.length)
  return sources.map(source => stem + source)
}

// A path that cannot be read, for whatever reason, cannot be a target
function isFile(path) {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}
