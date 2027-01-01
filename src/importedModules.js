import { distinct } from "./distinct.js"
import { dottedName, endOf, fixedString } from "./expressions.js"
import { isString } from "./isString.js"
import { isScript } from "./specifiers.js"
import { nodesIn } from "./syntaxNodes.js"

// Gives the node that names the module, for each kind of node that loads
// one or takes its types. A named export without a source gives null.
const MODULE_NAME_BY_NODE_TYPE = {
  ImportDeclaration: ({ source }) => source,
  ExportNamedDeclaration: ({ source }) => source,
  ExportAllDeclaration: ({ source }) => source,
  ImportExpression: ({ source }) => source,
  TSImportType: ({ source }) => source,
  TSExternalModuleReference: ({ expression }) => expression,
  CallExpression: moduleNameInCall
}

// Functions that take a module's name first: they load it, find it, or
// stand something in for it
const LOADERS = new Set([
  "require",
  "module.require",
  "require.resolve",
  "import.meta.resolve",
  "vi.mock",
  "vi.doMock",
  "vi.unmock",
  "vi.doUnmock",
  "vi.importActual",
  "vi.importMock",
  "jest.mock",
  "jest.doMock",
  "jest.setMock",
  "jest.unmock",
  "jest.dontMock",
  "jest.requireActual",
  "jest.requireMock",
  "jest.createMockFromModule",
  "jest.unstable_mockModule",
  "mock.module",
  "t.mock.module"
])

const REQUIRE_MAKERS = new Set(["createRequire", "module.createRequire"])

// Functions that load every file that matches a pattern
const PATTERN_LOADERS = new Set(["import.meta.glob", "require.context"])

// Gives, in the order of the source:
// - imports: the specifiers that are fixed strings
// - scriptUrls: the paths in new URL('./x.js', import.meta.url)
// - computedImports: the lines of imports whose path only the running code
//   knows
export function importedModules(body, source) {
  const nodes = nodesIn(body, mayName).sort((a, b) => a.start - b.start)
  const names = nodes
    .map(node => MODULE_NAME_BY_NODE_TYPE[node.type]?.(node))
    .filter(Boolean)
  const urls = nodes.map(urlBesideModule).filter(Boolean)
  const computed = [
    ...names.filter(isComputed),
    ...urls.filter(url => isComputed(url) && endsAsScript(url))
  ]
  return {
    imports: names.map(fixedString).filter(isString),
    scriptUrls: urls.map(fixedString).filter(isString),
    computedImports: linesAt(
      source,
      computed.map(({ start }) => start)
    )
  }
}

function mayName({ type }) {
  return MODULE_NAME_BY_NODE_TYPE[type] || type === "NewExpression"
}

function moduleNameInCall(call) {
  const callee = calleeName(call)
  if (PATTERN_LOADERS.has(callee)) return call
  const [name] = call.arguments
  // vi.mock(import('./x')) names the module in a node of its own
  if (LOADERS.has(callee) && name?.type !== "ImportExpression") return name
}

// createRequire(import.meta.url)('./x') does what require('./x') does
function calleeName({ callee }) {
  return callee.type === "CallExpression" &&
    REQUIRE_MAKERS.has(dottedName(callee.callee))
    ? "require"
    : dottedName(callee)
}

function urlBesideModule({ type, callee, arguments: args }) {
  if (type !== "NewExpression" || dottedName(callee) !== "URL") return
  const [path, base] = args
  if (base && dottedName(base) === "import.meta.url") return path
}

function isComputed(name) {
  return fixedString(name) === undefined
}

// As in `./worker-${name}.js`. Most other computed URLs are of data.
function endsAsScript(path) {
  return isScript(endOf(path))
}

// The lines that hold the positions, each line once
function linesAt(source, positions) {
  let line = 1
  let counted = 0
  return distinct(
    positions
      .toSorted((a, b) => a - b)
      .map(position => {
        line += source.slice(counted, position).split("\n").length - 1
        counted = position
        return line
      })
  )
}
