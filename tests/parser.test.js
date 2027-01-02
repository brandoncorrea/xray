import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { Parser } from "acorn"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import output from "../src/output.js"
import { createFileAnalyzer, jsxParser, selectParser } from "../src/parser.js"
import { shownPath } from "../src/shownPath.js"
import { tsxParser, typescriptParser } from "../src/typescriptParsers.js"

const analyzeFile = path => createFileAnalyzer()(path)

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), "xray-exports-"))
}

function rmdir(dir) {
  if (dir) rmSync(dir, { recursive: true, force: true })
}

function createFile(dir, content, filename = "test.js") {
  const file = join(dir, filename)
  writeFileSync(file, content)
  return file
}

function loadExports(content, filename) {
  const dir = makeTempDir()
  try {
    const { exports, reExports } = analyzeFile(
      createFile(dir, content, filename)
    )
    return { exports, reExports }
  } finally {
    rmdir(dir)
  }
}

function testExports(name, content, expectedResult, filename) {
  it(name, () => {
    const result = loadExports(content, filename)
    expect(result).toEqual(expectedResult)
  })
}

function testParseWarning(name, content, filename, reason = "") {
  it(name, () => {
    const dir = makeTempDir()
    const file = createFile(dir, content, filename)
    const spy = vi.spyOn(output, "error")
    try {
      const analysis = analyzeFile(file)
      expect(analysis).toEqual({
        exports: [],
        reExports: [],
        imports: [],
        scriptUrls: [],
        computedImports: [],
        lines: 0
      })
      expect(spy).toHaveBeenCalledOnce()
      expect(spy.mock.calls[0][0]).toContain(
        `xray: warning: failed to parse ${shownPath(file)}: ${reason}`
      )
    } finally {
      spy.mockRestore()
      rmdir(dir)
    }
  })
}

describe("analyzeFile exports", () => {
  testExports(
    "extracts export const",
    'export const foo = 42\nexport const bar = "hi"\n',
    { exports: ["foo", "bar"], reExports: [] }
  )

  testExports("extracts export function", "export function bar() {}\n", {
    exports: ["bar"],
    reExports: []
  })

  testExports(
    "extracts export async function",
    "export async function qux() {}\n",
    { exports: ["qux"], reExports: [] }
  )

  testExports("extracts export class", "export class Baz {}\n", {
    exports: ["Baz"],
    reExports: []
  })

  testExports(
    "extracts named export list",
    "const a = 1\nconst b = 2\nexport { a, b }\n",
    { exports: ["a", "b"], reExports: [] }
  )

  testExports(
    "extracts re-exports from another module",
    "export { foo, bar } from './other.js'\n",
    { exports: ["foo", "bar"], reExports: [] }
  )

  testExports(
    "extracts aliased named exports",
    "const internal = 1\nexport { internal as external }\n",
    { exports: ["external"], reExports: [] }
  )

  testExports(
    "tracks export default function",
    "export default function main() {}\nexport const named = 1\n",
    { exports: ["default", "named"], reExports: [] }
  )

  testExports("tracks export default class", "export default class App {}\n", {
    exports: ["default"],
    reExports: []
  })

  testExports("tracks export default expression", "export default 42\n", {
    exports: ["default"],
    reExports: []
  })

  testExports(
    "ignores comments that look like exports",
    "// export const fake = 1\nexport const real = 2\n",
    { exports: ["real"], reExports: [] }
  )

  testExports(
    "handles mixed export styles",
    [
      'export const VERSION = "1.0"',
      "export function scan() {}",
      "export class Scanner {}",
      "export async function init() {}",
      "const internal = 42",
      "export { internal }",
      "export { helper } from './utils.js'",
      "export default class Main {}",
      "// export const commented = true"
    ].join("\n"),
    {
      exports: [
        "VERSION",
        "scan",
        "Scanner",
        "init",
        "internal",
        "helper",
        "default"
      ],
      reExports: []
    }
  )

  testExports(
    "returns empty result for file with no exports",
    "const x = 1\n",
    { exports: [], reExports: [] }
  )

  testExports(
    "extracts export let and export var",
    "export let a = 1\nexport var b = 2\n",
    { exports: ["a", "b"], reExports: [] }
  )

  testExports(
    "extracts exports from minified single-line file",
    "export const a=1\nexport function b(){}\nexport class C{}",
    { exports: ["a", "b", "C"], reExports: [] }
  )

  testExports(
    "ignores block comments containing export syntax",
    "/* export const fake = 1 */\nexport const real = 2\n",
    { exports: ["real"], reExports: [] }
  )

  testExports(
    "extracts multi-line export list",
    [
      "const a = 1",
      "const b = 2",
      "const c = 3",
      "export {",
      "  a,",
      "  b,",
      "  c",
      "}"
    ].join("\n"),
    { exports: ["a", "b", "c"], reExports: [] }
  )

  testExports(
    "returns empty result for malformed JS that acorn cannot parse",
    "export const = ;; {{{",
    { exports: [], reExports: [] }
  )

  it("writes a warning when parsing fails", () => {
    const dir = makeTempDir()
    const file = createFile(dir, "export const = ;; {{{")
    const spy = vi.spyOn(output, "error")
    try {
      analyzeFile(file)
      expect(spy).toHaveBeenCalledOnce()
      const msg = spy.mock.calls[0][0]
      expect(msg).toContain("xray: warning:")
      expect(msg).toContain(shownPath(file))
    } finally {
      spy.mockRestore()
      rmdir(dir)
    }
  })

  testExports(
    "extracts string-literal aliased export name",
    "const foo = 1\nexport { foo as 'bar-baz' }\n",
    { exports: ["bar-baz"], reExports: [] }
  )

  testExports(
    "extracts exports from JSX file",
    'export function App() { return <div /> }\nexport const name = "app"\n',
    { exports: ["App", "name"], reExports: [] },
    "component.jsx"
  )

  testExports(
    "extracts exports from TSX file",
    'export function Page() { return <main /> }\nexport const route = "/home"\n',
    { exports: ["Page", "route"], reExports: [] },
    "page.tsx"
  )

  testExports(
    "tracks export * (star re-exports)",
    "export * from './foo.js'\n",
    { exports: [], reExports: ["./foo.js"] }
  )

  testExports(
    "tracks multiple star re-exports",
    "export * from './a.js'\nexport * from './b.js'\nexport * from './c.js'\n",
    { exports: [], reExports: ["./a.js", "./b.js", "./c.js"] }
  )

  testExports(
    "tracks star re-exports alongside named exports",
    [
      'export const version = "1.0"',
      "export * from './utils.js'",
      "export { helper } from './other.js'",
      "export * from './types.js'"
    ].join("\n"),
    { exports: ["version", "helper"], reExports: ["./utils.js", "./types.js"] }
  )
})

describe("analyzeFile destructured exports", () => {
  testExports(
    "extracts the names an object pattern binds",
    "const obj = {}\nexport const { a, b: c } = obj\n",
    { exports: ["a", "c"], reExports: [] }
  )

  testExports(
    "extracts the name an object rest element binds",
    "const obj = {}\nexport const { a, ...rest } = obj\n",
    { exports: ["a", "rest"], reExports: [] }
  )

  testExports(
    "extracts the names an array pattern binds, past holes and defaults",
    "const list = []\nexport const [d, , e = 1, ...f] = list\n",
    { exports: ["d", "e", "f"], reExports: [] }
  )

  testExports(
    "extracts the names nested patterns bind",
    "const obj = {}\nexport const { a: { b }, c: [d, { e = 1 }] } = obj\n",
    { exports: ["b", "d", "e"], reExports: [] }
  )

  testExports(
    "extracts each name of several destructuring declarators once",
    [
      "const x = { a: 1 }, y = { b: 2 }",
      "export const { a } = x, { b } = y",
      "export const [c] = [1]"
    ].join("\n"),
    { exports: ["a", "b", "c"], reExports: [] }
  )

  testExports(
    "extracts the names a typed pattern binds in a .ts file",
    [
      "interface Size { width: number; height: number }",
      "declare const size: Size",
      "export const { width, height }: Size = size"
    ].join("\n"),
    { exports: ["width", "height"], reExports: [] },
    "size.ts"
  )

  // No parser xray uses builds one today, so the parser is stood in for
  it("warns and skips a file with a pattern it does not know, rather than stop", () => {
    const dir = makeTempDir()
    const file = createFile(
      dir,
      "export const [void, x] = list\n",
      "discard.js"
    )
    const declaration = {
      type: "VariableDeclaration",
      declarations: [{ id: { type: "VoidPattern" } }]
    }
    const parse = vi.spyOn(Parser, "parse").mockReturnValue({
      body: [{ type: "ExportNamedDeclaration", declaration, specifiers: [] }]
    })
    const spy = vi.spyOn(output, "error")
    try {
      const analysis = analyzeFile(file)
      expect(analysis).toEqual({
        exports: [],
        reExports: [],
        imports: [],
        scriptUrls: [],
        computedImports: [],
        lines: 0
      })
      expect(spy).toHaveBeenCalledOnce()
      expect(spy.mock.calls[0][0]).toBe(
        `xray: warning: cannot index ${shownPath(file)}: unsupported binding pattern VoidPattern\n`
      )
    } finally {
      parse.mockRestore()
      spy.mockRestore()
      rmdir(dir)
    }
  })

  it("skips a file whose tree it fails to read, and says why", () => {
    const dir = makeTempDir()
    const file = createFile(dir, "export { x }\n", "malformed.js")
    const parse = vi.spyOn(Parser, "parse").mockReturnValue({
      body: [{ type: "ExportNamedDeclaration", declaration: null }]
    })
    const spy = vi.spyOn(output, "error")
    try {
      expect(analyzeFile(file)).toMatchObject({
        exports: [],
        imports: [],
        lines: 0
      })
      expect(spy.mock.calls).toEqual([
        [
          expect.stringContaining(
            `xray: warning: cannot index ${shownPath(file)}: `
          )
        ]
      ])
    } finally {
      parse.mockRestore()
      spy.mockRestore()
      rmdir(dir)
    }
  })
})

describe("analyzeFile exports from TypeScript", () => {
  testExports(
    "extracts exports from a .ts file with type annotations",
    [
      "export function lerp(from: number, to: number, t: number): number {",
      "  return from + (to - from) * t",
      "}"
    ].join("\n"),
    { exports: ["lerp"], reExports: [] },
    "lerp.ts"
  )

  testExports(
    "extracts exports from a .tsx file with JSX and generics",
    [
      "export function List<T>({ items }: { items: T[] }) {",
      "  return <ul>{items.map(item => <li>{String(item)}</li>)}</ul>",
      "}",
      "export const Pick = <T extends object>(props: { value: T }) => <b />",
      "export const Echo = <T,>(props: { value: T }) => <i />"
    ].join("\n"),
    { exports: ["List", "Pick", "Echo"], reExports: [] },
    "list.tsx"
  )

  testExports(
    "reads <T>value in a .ts file as a type assertion, not JSX",
    "const raw: unknown = 1\nexport const count = <number>raw\n",
    { exports: ["count"], reExports: [] },
    "count.ts"
  )

  testExports(
    "extracts exports from a typed .mts file",
    "export const port: number = 8080\n",
    { exports: ["port"], reExports: [] },
    "port.mts"
  )

  testExports(
    "extracts exports from a typed .cts file",
    'export const host: string = "localhost"\n',
    { exports: ["host"], reExports: [] },
    "host.cts"
  )

  const DECLARATION_FILE = [
    "export const VERSION: string",
    "export function greet(name: string): void",
    "export class Widget { render(): void }"
  ].join("\n")

  testExports(
    "extracts exports from a .d.ts declaration file",
    DECLARATION_FILE,
    { exports: ["VERSION", "greet", "Widget"], reExports: [] },
    "widget.d.ts"
  )

  testExports(
    "extracts exports from a .d.mts declaration file",
    DECLARATION_FILE,
    { exports: ["VERSION", "greet", "Widget"], reExports: [] },
    "widget.d.mts"
  )

  testExports(
    "extracts exports from a .d.cts declaration file",
    DECLARATION_FILE,
    { exports: ["VERSION", "greet", "Widget"], reExports: [] },
    "widget.d.cts"
  )

  it("reads export * as ns in a .ts file the same way as in a .js file", () => {
    const source = "export * as shapes from './shapes.js'\n"
    const typescript = loadExports(source, "index.ts")
    expect(typescript).toEqual(loadExports(source, "index.js"))
  })

  testExports(
    "extracts exports from a .ts file with class, member and parameter decorators",
    [
      "function tracked(...args: unknown[]) {}",
      "@tracked",
      "export class Service {",
      "  @tracked run() {}",
      "  constructor(@tracked private readonly name: string) {}",
      "}"
    ].join("\n"),
    { exports: ["Service"], reExports: [] },
    "service.ts"
  )

  testExports(
    "extracts classes with a standard decorator after export",
    [
      "declare const logged: any",
      "export @logged class Job {}",
      "export default @logged class {}"
    ].join("\n"),
    { exports: ["Job", "default"], reExports: [] },
    "job.ts"
  )

  testExports(
    "extracts a class with a standard decorator and a parameter decorator",
    [
      "declare const logged: any, inject: any",
      "export @logged class Queue {",
      "  constructor(@inject private readonly store: string) {}",
      "}"
    ].join("\n"),
    { exports: ["Queue"], reExports: [] },
    "queue.ts"
  )

  testExports(
    "extracts a class with a standard decorator and a decorated declare field",
    "declare const dec: any\nexport @dec class A { @dec declare y: number }\n",
    { exports: ["A"], reExports: [] },
    "declared.ts"
  )

  testExports(
    "extracts an abstract class with a standard decorator and a decorated abstract field",
    "declare const dec: any\nexport @dec abstract class A { @dec abstract y: number }\n",
    { exports: ["A"], reExports: [] },
    "abstract.ts"
  )

  testExports(
    "extracts a class with a decorated computed member and a decorated declare field",
    "declare const dec: any, key: string\nexport class A { @dec [key] = 1; @dec declare y: number }\n",
    { exports: ["A"], reExports: [] },
    "computed.ts"
  )

  testExports(
    "extracts a class with a standard decorator from a .tsx file",
    [
      "declare const logged: any",
      "export @logged class Panel { render() { return <div /> } }"
    ].join("\n"),
    { exports: ["Panel"], reExports: [] },
    "panel.tsx"
  )

  // TypeScript 5 asks for parentheses here (TS1497); older code has it
  testExports(
    "extracts a class with a decorator only the legacy grammar accepts",
    "declare const factory: any\n@factory().decorate\nexport class Legacy {}\n",
    { exports: ["Legacy"], reExports: [] },
    "legacy.ts"
  )

  testExports(
    "extracts exports from a .ts file with an accessor field",
    "export class Counter {\n  accessor count: number = 0\n}\n",
    { exports: ["Counter"], reExports: [] },
    "counter.ts"
  )

  testExports(
    "lists an overloaded function once",
    [
      "export function parse(input: string): number",
      "export function parse(input: number): string",
      "export function parse(input: unknown): unknown { return input }"
    ].join("\n"),
    { exports: ["parse"], reExports: [] },
    "parse.ts"
  )

  testExports(
    "extracts the outermost name of a dotted namespace",
    "export namespace Geometry.Shapes.Round { export const pi = 3.14 }\n",
    { exports: ["Geometry"], reExports: [] },
    "geometry.ts"
  )

  testExports(
    "extracts exports from a declaration file whose ambient module re-exports an import",
    [
      "export interface Options { verbose: boolean }",
      "declare module 'virtual:schema' {",
      "  import * as schema from './schema'",
      "  export { schema }",
      "}"
    ].join("\n"),
    { exports: ["Options"], reExports: [] },
    "virtual.d.ts"
  )

  testExports(
    "lists no name for an exported module named by a string",
    [
      "export interface Options { verbose: boolean }",
      "export declare module 'virtual:config' { export const level: number }"
    ].join("\n"),
    { exports: ["Options"], reExports: [] },
    "config.d.ts"
  )

  it("indexes without a warning a namespace that exports a name imported around it", () => {
    const dir = makeTempDir()
    const source = [
      "declare module 'virtual:helpers' {",
      "  export const version: string",
      "}",
      "declare module 'virtual:stream' {",
      "  import * as helpers from 'virtual:helpers'",
      "  namespace Stream {",
      "    export { helpers }",
      "  }",
      "  export = Stream",
      "}"
    ].join("\n")
    const file = createFile(dir, source, "stream.d.ts")
    const spy = vi.spyOn(output, "error")
    try {
      const analysis = analyzeFile(file)
      expect(analysis).toEqual({
        exports: [],
        reExports: [],
        imports: ["virtual:helpers"],
        scriptUrls: [],
        computedImports: [],
        lines: 10
      })
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
      rmdir(dir)
    }
  })
})

describe("analyzeFile declaration merging", () => {
  testExports(
    "extracts exports beside a class merged with a global var",
    [
      "export {}",
      "declare abstract class Walker { abstract step(): void }",
      "interface Walker { stride: number }",
      "export interface WalkerConstructor { readonly prototype: Walker }",
      "declare global { var Walker: WalkerConstructor }"
    ].join("\n"),
    { exports: ["WalkerConstructor"], reExports: [] },
    "walker.d.ts"
  )

  testExports(
    "extracts exports beside a namespace import merged with a global var",
    [
      "import * as clock from './clock'",
      "export type Tick = number",
      "declare global {",
      "  interface Clock extends clock.Clock {}",
      "  var clock: Clock",
      "}"
    ].join("\n"),
    { exports: ["Tick"], reExports: [] },
    "clock-global.d.ts"
  )
})

describe("analyzeFile type-level exports", () => {
  testExports(
    "extracts type aliases and interfaces, including a default interface",
    [
      "export type Id = string",
      "export interface User { id: Id }",
      "export default interface Props { user: User }"
    ].join("\n"),
    { exports: ["Id", "User", "default"], reExports: [] },
    "user.ts"
  )

  testExports(
    "extracts enums and const enums",
    "export enum Color { Red }\nexport const enum Flag { On = 1 }\n",
    { exports: ["Color", "Flag"], reExports: [] },
    "color.ts"
  )

  testExports(
    "extracts export declare forms",
    [
      "export declare const VERSION: string",
      "export declare function greet(name: string): void",
      "export declare class Widget {}",
      "export declare namespace Settings { const debug: boolean }",
      "export declare enum Level { Low }"
    ].join("\n"),
    {
      exports: ["VERSION", "greet", "Widget", "Settings", "Level"],
      reExports: []
    },
    "ambient.ts"
  )

  testExports(
    "extracts type-only export lists",
    [
      "type Id = string",
      "interface User { id: Id }",
      "export type { Id }",
      "export { type User }"
    ].join("\n"),
    { exports: ["Id", "User"], reExports: [] },
    "ids.ts"
  )

  testExports(
    "extracts names re-exported with type-only from forms",
    [
      "export type { Id } from './ids'",
      "export { type User, createUser } from './users'"
    ].join("\n"),
    { exports: ["Id", "User", "createUser"], reExports: [] },
    "index.ts"
  )

  testExports(
    "tracks export type * as a star re-export",
    "export type * from './types'\n",
    { exports: [], reExports: ["./types"] },
    "index.ts"
  )

  testExports(
    "extracts type and value exports mixed in one file",
    [
      "export interface Point { x: number; y: number }",
      "export const origin: Point = { x: 0, y: 0 }",
      "export type Distance = number",
      "export function distance(a: Point, b: Point): Distance {",
      "  return Math.hypot(a.x - b.x, a.y - b.y)",
      "}",
      "export default class Plane {}"
    ].join("\n"),
    {
      exports: ["Point", "origin", "Distance", "distance", "default"],
      reExports: []
    },
    "plane.ts"
  )
})

describe("analyzeFile TypeScript syntax", () => {
  testExports(
    "extracts exports from a .ts file using satisfies, as and as const",
    [
      "type Config = { name: string }",
      "export const config = { name: 'app' } satisfies Config",
      "export const modes = ['light', 'dark'] as const",
      "export const fallback = (config as unknown) as Config"
    ].join("\n"),
    { exports: ["config", "modes", "fallback"], reExports: [] },
    "config.ts"
  )

  testExports(
    "extracts a generic abstract class with parameter properties",
    [
      "export abstract class Repository<T extends object> {",
      "  constructor(protected readonly table: string, private cache?: Map<string, T>) {}",
      "  abstract find(id: string): T | undefined",
      "}"
    ].join("\n"),
    { exports: ["Repository"], reExports: [] },
    "repository.ts"
  )

  testParseWarning(
    "warns and returns an empty analysis when a .ts file cannot be parsed",
    "export function broken(: number {\n",
    "broken.ts"
  )

  it("indexes without a warning a .ts file tsc rejects only in its checker", () => {
    const dir = makeTempDir()
    const source = "let total = 1\nlet total = 2\nexport { total }\n"
    const file = createFile(dir, source, "recovered.ts")
    const spy = vi.spyOn(output, "error")
    try {
      const analysis = analyzeFile(file)
      expect(analysis).toEqual({
        exports: ["total"],
        reExports: [],
        imports: [],
        scriptUrls: [],
        computedImports: [],
        lines: 3
      })
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
      rmdir(dir)
    }
  })

  testExports(
    "extracts exports from a .ts file using import x = require()",
    "import fs = require('fs')\nexport const read = fs.readFileSync\n",
    { exports: ["read"], reExports: [] },
    "read.ts"
  )
})

describe("analyzeFile TypeScript syntax errors Babel can recover from", () => {
  testExports(
    "extracts exports from a .ts file with an optional rest parameter under @ts-ignore",
    [
      "export class Shelf<V> {",
      "  items: V[] = []",
      "  toSpliced(start: number, deleteCount?: number): V[]",
      "  // @ts-ignore",
      "  toSpliced(start: unknown, deleteCount?: unknown, ...items?: unknown[]): V[] {",
      "    return this.items.slice()",
      "  }",
      "}"
    ].join("\n"),
    { exports: ["Shelf"], reExports: [] },
    "shelf.ts"
  )

  testParseWarning(
    "warns on a missing semicolon between statements in a .ts file",
    "export const a = 1 export const b = 2\n",
    "nosemi.ts"
  )

  testParseWarning(
    "warns on a mismatched JSX closing tag in a .tsx file",
    "export const C = () => <div></span>\n",
    "mismatched.tsx"
  )

  testParseWarning(
    "tells the place of a type parameter that a .tsx file needs a comma after",
    "export const same = <T>(x) => x\n",
    "generic.tsx",
    "Single type parameter T should have a trailing comma. Example usage: <T,>. (1:21)\n"
  )

  testParseWarning(
    "warns on a legacy octal literal in a .ts file",
    "export const n = 010\n",
    "octal.ts"
  )

  testExports(
    "extracts a namespace written module Name {}, which TypeScript 5 accepts",
    "module Legacy { export const ok = 1 }\nexport module Outer { export const ok = Legacy.ok }\n",
    { exports: ["Outer"], reExports: [] },
    "legacy.ts"
  )

  testExports(
    "extracts a namespace written declare module Name {} from a declaration file",
    "declare module Legacy { const ok: number }\nexport declare module Typed { const ok: number }\n",
    { exports: ["Typed"], reExports: [] },
    "typed.d.ts"
  )

  testParseWarning(
    "reports the first of several syntax errors, as for a .js file",
    "export const a = 010\nexport const b = 1 export const c = 2\n",
    "two-errors.ts",
    "Legacy octal literals are not allowed in strict mode. (1:17)"
  )
})

// Standard decorators record these rather than stop; tsc rejects each in both modes
describe("analyzeFile decorator forms tsc rejects, in a file standard decorators parse", () => {
  testParseWarning(
    "warns on decorator arguments outside the parentheses",
    "declare const dec: any, factory: any\nexport @dec class Z {}\n@(factory)() export class B {}\n",
    "paren-call.ts",
    "Decorator arguments must be moved inside parentheses: use '@(decorator(args))' instead of '@(decorator)(args)'. (3:10)"
  )

  testParseWarning(
    "warns on a decorated object literal property",
    "declare const dec: any\nexport @dec class Z {}\nexport const o = { @dec a: 1 }\n",
    "object-property.ts",
    "Decorators cannot be used to decorate object literal properties. (3:19)"
  )

  testParseWarning(
    "warns on a decorated declare field with an initializer",
    "declare const dec: any\nexport @dec class Z {}\nexport class B { @dec declare y = 1 }\n",
    "declare-initializer.ts",
    "Initializers are not allowed in ambient contexts. (3:32)"
  )
})

describe("analyzeFile reports the syntax error, not a decorator, in either mode", () => {
  testParseWarning(
    "reports the error after a decorator only decorators-legacy accepts",
    [
      "declare const factory: any",
      "@factory().decorate export class B {}",
      "export function broken(: number) {}"
    ].join("\n"),
    "legacy-then-error.ts",
    "Unexpected token (3:23)"
  )

  testParseWarning(
    "reports the error after a decorator only standard decorators accept",
    [
      "declare const logged: any",
      "export @logged class Queue {}",
      "export function broken(: number) {}"
    ].join("\n"),
    "standard-then-error.ts",
    "Unexpected token (3:23)"
  )

  testParseWarning(
    "reports a missing semicolon before a decorator only standard decorators accept",
    [
      "export const a = 1 export const b = 2",
      "declare const logged: any",
      "export @logged class Job {}"
    ].join("\n"),
    "semicolon-then-standard.ts",
    "Missing semicolon. (1:18)"
  )

  testParseWarning(
    "reports a legacy octal before a decorator only standard decorators accept",
    [
      "export const n = 010",
      "declare const logged: any",
      "export @logged class Job {}"
    ].join("\n"),
    "octal-then-standard.ts",
    "Legacy octal literals are not allowed in strict mode. (1:17)"
  )

  testParseWarning(
    "reports a mismatched JSX tag before a decorator only standard decorators accept",
    [
      "export const C = () => <div></span>",
      "declare const logged: any",
      "export @logged class Job {}"
    ].join("\n"),
    "tag-then-standard.tsx",
    "Expected corresponding JSX closing tag for <div>. (1:28)"
  )

  testParseWarning(
    "reports a legacy octal before a decorator only decorators-legacy accepts",
    [
      "export const n = 010",
      "declare const factory: any",
      "@factory().decorate export class B {}"
    ].join("\n"),
    "octal-then-legacy.ts",
    "Legacy octal literals are not allowed in strict mode. (1:17)"
  )

  testParseWarning(
    "reports a missing semicolon, not a decorated declare field, after export @dec class",
    [
      "declare const dec: any",
      "export @dec class Z {}",
      "export class D { @dec declare y: number }",
      "export const a = 1 export const b = 2"
    ].join("\n"),
    "declared-then-semicolon.ts",
    "Missing semicolon. (4:18)"
  )

  testParseWarning(
    "reports what decorators-legacy says when both stop at one place",
    "declare const factory: any\n@(factory class B {}\n",
    "open-parenthesis.ts",
    'Unexpected token, expected "," (2:10)'
  )

  // Standard decorators record an error for @(factory)(), which legacy
  // reads, so here both parses read the whole file and record an error
  testParseWarning(
    "reports a missing semicolon, not a decorator only legacy reads, when both parses finish",
    [
      "declare const dec: any, factory: any",
      "@(factory)() export class B {}",
      "export const a = 1 export const b = 2"
    ].join("\n"),
    "paren-call-then-semicolon.ts",
    "Missing semicolon. (3:18)"
  )

  testParseWarning(
    "reports the later of two errors on one line, by position",
    "declare const logged: any; export @logged class Queue {} export function broken(: number) {}",
    "one-line.ts",
    "Unexpected token (1:80)"
  )
})

function testParser(kind, ext, expectedParser) {
  it(`selects the ${kind} parser on ${ext}`, () => {
    const parser = selectParser(`blah${ext}`)
    expect(parser).toBe(expectedParser)
  })
}

describe("Parser", () => {
  testParser("JSX", ".jsx", jsxParser)
  testParser("TSX", ".tsx", tsxParser)
  testParser("default", ".js", Parser)
  testParser("TypeScript", ".ts", typescriptParser)
})

describe("createFileAnalyzer, for files that hold the same", () => {
  let dir

  beforeEach(() => {
    dir = makeTempDir()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmdir(dir)
  })

  function analyzeAll(content, filenames) {
    const analyze = createFileAnalyzer()
    return filenames.map(name => analyze(createFile(dir, content, name)))
  }

  it("parses them once", () => {
    const parse = vi.spyOn(Parser, "parse")
    const [one, other] = analyzeAll("export const a = 1\n", ["a.js", "b.mjs"])
    expect(other).toEqual(one)
    expect(other).toMatchObject({ exports: ["a"], lines: 1 })
    expect(parse).toHaveBeenCalledOnce()
  })

  it("parses each by its own extension", () => {
    const [script, module] = analyzeAll("return import('./a.js')\n", [
      "a.cjs",
      "a.js"
    ])
    expect(script.imports).toEqual(["./a.js"])
    expect(module.imports).toEqual([])

    const [types, source] = analyzeAll("export const a\n", ["a.d.ts", "a.ts"])
    expect(types.exports).toEqual(["a"])
    expect(source.exports).toEqual([])
  })

  it("warns of each that it cannot parse", () => {
    const error = vi.spyOn(output, "error")
    analyzeAll("const = 1\n", ["a.js", "b.js"])
    expect(error.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining("a.js: "),
      expect.stringContaining("b.js: ")
    ])
  })
})
