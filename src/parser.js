import { Parser } from "acorn"
import acornJsx from "acorn-jsx"

import { MissingCompilerError } from "./astroCompiler.js"
import { astroParser } from "./astroParser.js"
import { distinct } from "./distinct.js"
import { readText } from "./fileSystem.js"
import { importedModules } from "./importedModules.js"
import output from "./output.js"
import { remembering } from "./remembering.js"
import { shownPath } from "./shownPath.js"
import {
  declarationParser,
  tsxParser,
  typescriptParser
} from "./typescriptParsers.js"

export const jsxParser = Parser.extend(acornJsx())

// First match wins, so declaration files must come before .ts
const GRAMMARS = [
  { extensions: [".d.ts", ".d.mts", ".d.cts"], parser: declarationParser },
  { extensions: [".ts", ".mts", ".cts"], parser: typescriptParser },
  { extensions: [".tsx"], parser: tsxParser },
  { extensions: [".jsx"], parser: jsxParser },
  { extensions: [".astro"], parser: astroParser },
  { extensions: [".cjs"], parser: Parser, sourceType: "commonjs" }
]
const JAVASCRIPT_MODULE = { parser: Parser }

// The parts of a destructuring pattern that may bind names
const PATTERN_PARTS = {
  ObjectPattern: ({ properties }) => properties,
  Property: ({ value }) => [value],
  RestElement: ({ argument }) => [argument],
  ArrayPattern: ({ elements }) => elements.filter(Boolean),
  AssignmentPattern: ({ left }) => [left]
}

const NOTHING_FOUND = {
  exports: [],
  reExports: [],
  imports: [],
  scriptUrls: [],
  computedImports: [],
  lines: 0
}

// A failure to read a parsed tree is a gap or a bug in xray, not an error in
// the file
class UnreadableTreeError extends Error {}

// Gives a function that tells what a file exports and imports. A project can
// hold other checkouts of itself, so files that hold the same are parsed once.
// It keeps the text of each, so one serves one scan.
export function createFileAnalyzer() {
  const analyzerFor = remembering(grammar =>
    remembering(source => analyze(source, grammar))
  )

  return filePath => {
    try {
      return analyzerFor(grammarOf(filePath))(readText(filePath))
    } catch (error) {
      return withoutAnalysis(filePath, error)
    }
  }
}

export function selectParser(filePath) {
  return grammarOf(filePath).parser
}

function grammarOf(filePath) {
  return (
    GRAMMARS.find(({ extensions }) => hasExtension(filePath, extensions)) ??
    JAVASCRIPT_MODULE
  )
}

function analyze(source, { parser, sourceType = "module" }) {
  const { body } = parser.parse(source, { sourceType, ecmaVersion: "latest" })
  try {
    return {
      ...exportedNames(body),
      ...importedModules(body, source),
      lines: countLines(source)
    }
  } catch ({ message }) {
    throw new UnreadableTreeError(message)
  }
}

// The failure is told, and skips the file, so that no file ends a scan
function withoutAnalysis(filePath, error) {
  if (error instanceof MissingCompilerError) {
    return { ...NOTHING_FOUND, isUnread: true }
  }
  const failure =
    error instanceof UnreadableTreeError ? "cannot index" : "failed to parse"
  output.error(
    `xray: warning: ${failure} ${shownPath(filePath)}: ${error.message}\n`
  )
  return NOTHING_FOUND
}

function exportedNames(body) {
  const exports = []
  const reExports = []

  for (const node of body) {
    if (node.type === "ExportNamedDeclaration") {
      collectNamedExports(exports, node)
    } else if (node.type === "ExportDefaultDeclaration") {
      exports.push("default")
    } else if (node.type === "ExportAllDeclaration") {
      reExports.push(node.source.value)
    }
  }

  return { exports: distinct(exports), reExports }
}

function countLines(source) {
  if (!source) return 0
  const lines = source.split("\n")
  return source.endsWith("\n") ? lines.length - 1 : lines.length
}

function collectNamedExports(exports, node) {
  if (node.declaration) exports.push(...nameFromDeclaration(node.declaration))
  for (const { exported } of node.specifiers) {
    exports.push(exported.name || exported.value)
  }
}

function nameFromDeclaration({ type, declarations, id }) {
  if (type === "VariableDeclaration") {
    return declarations.flatMap(d => boundNames(d.id))
  }
  // declare module 'x' {} describes another module, and binds no name here
  if (id.type === "Literal") return []
  return [outermostName(id)]
}

// export const { a, b: [c = 1], ...d } = obj binds a, c and d
function boundNames(pattern) {
  if (pattern.type === "Identifier") return [pattern.name]
  const parts = PATTERN_PARTS[pattern.type]
  if (!parts) throw new Error(`unsupported binding pattern ${pattern.type}`)
  return parts(pattern).flatMap(boundNames)
}

// namespace A.B.C {} binds A
function outermostName(id) {
  return id.type === "TSQualifiedName" ? outermostName(id.left) : id.name
}

function hasExtension(path, extensions) {
  return extensions.some(ext => path.endsWith(ext))
}
