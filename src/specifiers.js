import { isBuiltin } from "node:module"
import { isAbsolute, join } from "node:path"
import { fileURLToPath } from "node:url"

import { distinct } from "./distinct.js"
import { withSlashes } from "./scanPaths.js"

// No npm package can have a name that starts like this
const ALIAS_STARTS = ["@/", "~", "#"]

// Such as node:fs, bun:test, virtual:icons or https://example.com/x.js
const SCHEME = /^[a-z][a-z\d+.-]+:/i

const SCRIPT_EXTENSION = /\.[cm]?[jt]sx?$/

export function isScript(path) {
  return SCRIPT_EXTENSION.test(path)
}

export function isDeclaration(path) {
  return /\.d\.[cm]?ts$/.test(path)
}

// What only people write, and no build
export function isTypeScriptSource(path) {
  return /\.[cm]?tsx?$/.test(path) && !isDeclaration(path)
}

export function isAlias(specifier) {
  return ALIAS_STARTS.some(start => specifier.startsWith(start))
}

export function comesWithRuntime(specifier) {
  return isBuiltin(specifier) || specifier === "bun" || SCHEME.test(specifier)
}

// The path a specifier such as ./x, /x, C:/x or file:///x gives, or
// undefined for any other. On Windows C: is a drive and not a scheme.
export function pathGiven(specifier, importerFolder) {
  if (specifier.toLowerCase().startsWith("file:")) return pathOfUrl(specifier)
  // Those that end in . or .. are folders, as if they ended in /
  const given = withSlashes(specifier)
  const path = /(?:^|\/)\.\.?$/.test(given) ? `${given}/` : given
  if (isAbsolute(path)) return path
  return /^\.\.?\//.test(path) ? join(importerFolder, path) : undefined
}

// What a specifier may stand for. For import and for bundlers a query or a
// fragment can follow it, and %20 is a space. For require() a file can have
// ? and # in its name. The # at the start of a name is part of it.
export function readingsOf(specifier) {
  const bare = specifier.slice(0, 1) + specifier.slice(1).split(/[?#]/)[0]
  return distinct([specifier, bare, decoded(bare)])
}

// @scope/name/a/b is ./a/b in @scope/name
export function splitSpecifier(specifier) {
  const segments = specifier.split("/")
  const nameLength = specifier.startsWith("@") ? 2 : 1
  return {
    name: segments.slice(0, nameLength).join("/"),
    subpath: [".", ...segments.slice(nameLength)].join("/")
  }
}

function decoded(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

// One that names another computer, or is no proper URL, gives no path
function pathOfUrl(url) {
  try {
    return fileURLToPath(url)
  } catch {
    return undefined
  }
}
