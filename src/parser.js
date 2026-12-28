import { readFileSync } from 'node:fs'
import { Parser } from 'acorn'
import acornJsx from 'acorn-jsx'
import output from './output.js'
import { distinct } from './distinct.js'
import {
  declarationParser,
  tsxParser,
  typescriptParser
} from './typescriptParsers.js'

export const jsxParser = Parser.extend(acornJsx())
const PARSER_OPTIONS = { sourceType: 'module', ecmaVersion: 'latest' }

// First match wins, so declaration files must come before .ts
const PARSERS_BY_EXTENSION = [
  { extensions: ['.d.ts', '.d.mts', '.d.cts'], parser: declarationParser },
  { extensions: ['.ts', '.mts', '.cts'], parser: typescriptParser },
  { extensions: ['.tsx'], parser: tsxParser },
  { extensions: ['.jsx'], parser: jsxParser }
]

// The parts of a destructuring pattern that may bind names
const PATTERN_PARTS = {
  ObjectPattern: ({ properties }) => properties,
  Property: ({ value }) => [value],
  RestElement: ({ argument }) => [argument],
  ArrayPattern: ({ elements }) => elements.filter(Boolean),
  AssignmentPattern: ({ left }) => [left]
}

// A pattern the table lacks is a gap in xray, not an error in the file
class UnsupportedPatternError extends Error {}

// That gap skips the file, so one file cannot stop a scan. Any other
// failure to read a parsed tree is a bug in xray, and throws.
export function analyzeFile(filePath) {
  const { body, lines } = parseFileAst(filePath)
  try {
    return { ...exportsAndImports(body), lines }
  } catch (err) {
    if (!(err instanceof UnsupportedPatternError)) throw err
    output.error(`xray: warning: cannot index ${filePath}: ${err.message}\n`)
    return { exports: [], reExports: [], imports: [], lines: 0 }
  }
}

export function selectParser(filePath) {
  const match = PARSERS_BY_EXTENSION
    .find(({ extensions }) => hasExtension(filePath, extensions))
  return match ? match.parser : Parser
}

function parseFileAst(filePath) {
  try {
    const source = readFileSync(filePath, 'utf-8')
    const body = selectParser(filePath).parse(source, PARSER_OPTIONS).body
    return { body, lines: countLines(source) }
  } catch (err) {
    output.error(`xray: warning: failed to parse ${filePath}: ${err.message}\n`)
    return { body: [], lines: 0 }
  }
}

function exportsAndImports(body) {
  const exports = []
  const reExports = []
  const imports = []

  for (const node of body) {
    imports.push(...importedModules(node))
    if (node.type === 'ExportNamedDeclaration')
      collectNamedExports(exports, node)
    else if (node.type === 'ExportDefaultDeclaration')
      exports.push('default')
    else if (node.type === 'ExportAllDeclaration')
      reExports.push(node.source.value)
  }

  return { exports: distinct(exports), reExports, imports }
}

function countLines(source) {
  if (!source) return 0
  const lines = source.split('\n')
  return source.endsWith('\n') ? lines.length - 1 : lines.length
}

function importedModules(node) {
  if (node.source)
    return [node.source.value]
  if (node.type === 'TSImportEqualsDeclaration')
    return requiredModule(node)
  if (node.declaration?.type === 'TSImportEqualsDeclaration')
    return requiredModule(node.declaration)
  return []
}

// import x = require('./x') names a module; import x = A.b does not
function requiredModule({ moduleReference }) {
  return moduleReference.type === 'TSExternalModuleReference'
    ? [moduleReference.expression.value]
    : []
}

function collectNamedExports(exports, node) {
  if (node.declaration)
    exports.push(...nameFromDeclaration(node.declaration))
  for (const { exported } of node.specifiers)
    exports.push(exported.name || exported.value)
}

function nameFromDeclaration({ type, declarations, id }) {
  if (type === 'VariableDeclaration')
    return declarations.flatMap(d => boundNames(d.id))
  // declare module 'x' {} describes another module, and binds no name here
  if (id.type === 'Literal')
    return []
  return [outermostName(id)]
}

// export const { a, b: [c = 1], ...d } = obj binds a, c and d
function boundNames(pattern) {
  if (pattern.type === 'Identifier')
    return [pattern.name]
  const parts = PATTERN_PARTS[pattern.type]
  if (!parts)
    throw new UnsupportedPatternError(`unsupported binding pattern ${pattern.type}`)
  return parts(pattern).flatMap(boundNames)
}

// namespace A.B.C {} binds A
function outermostName(id) {
  return id.type === 'TSQualifiedName' ? outermostName(id.left) : id.name
}

function hasExtension(path, extensions) {
  return extensions.some(ext => path.endsWith(ext))
}
