import { distinct } from "./distinct.js"
import { isString } from "./isString.js"

// Parts of a path that Node allows in no target
const REFUSED_SEGMENTS = [".", "..", "node_modules"]

// The files, as './…' paths, that a package's exports give for a subpath
// such as '.' or './rules'. Node takes the first condition that holds, but
// which ones hold depends on who runs the code: import or require, types,
// browser, development. TypeScript also goes on to the next one when a
// target has no file, or is null. So each condition is followed, those after
// `default` too, and each entry of an array.
export function exportTargets(exports, subpath) {
  const targetBySubpath = hasSubpaths(exports) ? exports : { ".": exports }
  return targetsOf(targetBySubpath, subpath).filter(staysInPackage)
}

// What a package's imports give for a name such as '#rules', in the same
// way: './…' paths, or the names of packages
export function importTargets(imports, name) {
  return targetsOf(imports ?? {}, name).filter(target =>
    /^\.*\//.test(target) ? staysInPackage(target) : true
  )
}

// The same for any table whose keys and targets may hold a *
export function targetsOf(targetByKey, key) {
  return distinct(
    entriesFor(targetByKey, key).flatMap(({ target, match }) =>
      targetsIn(target).map(path => path.replaceAll("*", () => match))
    )
  )
}

// The best match alone counts. To TypeScript ./a* matches ./a as well, and
// to Node its * stands for one character or more.
function entriesFor(targetByKey, key) {
  // Only a pattern fills in the *, so here it stands for itself
  if (Object.hasOwn(targetByKey, key)) {
    return [{ target: targetByKey[key], match: "*" }]
  }
  const patterns = Object.keys(targetByKey)
    .filter(it => matchesPattern(it, key))
    .sort(compareSpecificity)
  const forNode = patterns.find(({ length }) => length <= key.length)
  return distinct([patterns[0], forNode])
    .filter(isString)
    .map(pattern => {
      const [base, trailer] = pattern.split("*")
      return {
        target: targetByKey[pattern],
        match: key.slice(base.length, key.length - trailer.length)
      }
    })
}

// The keys of a string are numbers
function hasSubpaths(exports) {
  return Object.keys(exports).some(key => key.startsWith("."))
}

function matchesPattern(pattern, key) {
  const parts = pattern.split("*")
  const [base, trailer] = parts
  return (
    parts.length === 2 &&
    key.length >= pattern.length - 1 &&
    key.startsWith(base) &&
    key.endsWith(trailer)
  )
}

// Node's order: the longest part before the *, then the longest key
function compareSpecificity(a, b) {
  return b.indexOf("*") - a.indexOf("*") || b.length - a.length
}

function targetsIn(target) {
  if (typeof target === "string") return [target]
  return Object.values(target ?? {}).flatMap(targetsIn)
}

// As Node has it, a target starts with ./ and cannot leave the package
function staysInPackage(path) {
  const [start, ...segments] = path.split("/")
  return (
    start === "." &&
    !segments.some(segment => REFUSED_SEGMENTS.includes(segment))
  )
}
