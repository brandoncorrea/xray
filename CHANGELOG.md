# Changelog

All notable changes to xray are documented in this file.

## Unreleased

### Breaking changes

- **Bun 1.5 or later, and no longer Node.js** — xray runs on Bun only. Started by Node, or by an older Bun, it says so on stderr and exits 1, with nothing on stdout. Install it from its repository with `bun add`, and start it as `xray`, or as `bun xray` in a project that has it. What xray finds stays the same: files that Node would find for an import are still listed
- **No `.env` files** — Bun would load those of the folder it is started in, and xray tells it not to, so `xray.config.js` has the environment it had on Node
- **`xray.config.js` runs on Bun too** — it may be written for either. An exit code that it sets with `process.exitCode` is now the one xray exits with, unless xray itself fails. An error that it throws after it has loaded, as from a timer, still gives exit code 1, and no longer cuts the output short
- **Output that cannot be written is an error** — when stdout takes no more, as on a full disk, xray says so on stderr and exits 1, where it exited 0 without a word. A reader that stops early, such as `head`, still ends xray quietly

### Changes to the output

- **Order on Windows** — when two packages of a workspace have one name, their files are listed in the order they have on Linux and macOS. Everywhere else the order stays as it was: Node read each folder by name, Bun does not, and so xray now does it itself
- **Messages** — what a warning quotes of an error in a `package.json` or `lerna.json` is in Bun's words. In a warning of a TypeScript file with a syntax error, the place may be the start of what is wrong, where it was the end, and now and then the reason is another

### Features

- **A compiled command** — `bun run build`, in a clone of xray, writes `dist/xray`: one file for the kind of computer it is built on, which needs neither Bun nor `node_modules`. It is compiled ahead of time, which Bun calls experimental: on Linux, a project of a hundred files takes 0.1 s where the source takes 0.4 s, and one of 3,267 files takes 4 s of CPU time and 112 MB where the source takes 13 s and 227 MB, both in about 4 s. Built-in objects are read-only in it: an `xray.config.js` that changes one, such as `Array.prototype.push`, or that imports a package that does, ends xray with an error that says so and what to do, unless it catches the error or makes the change with `Reflect`. The source, as `bun xray`, still allows it
- **Faster** — a project of 3,267 files, half of them in a second checkout of it, takes 4.1 s where 0.3.0 took 6.7 s on Node. Files that hold the same are parsed once, an import is found once for all the files of a folder, and the disk is asked far less. xray uses more than one processor core for it: 13.5 s of CPU time in all, where 0.3.0 used 10.6 s

### Fixes

- **Complete output through pipes, on Bun** — Bun drops what it has not yet written when a program exits, so xray waits for it in Bun's own way, however slow the reader, with and without `-o`

### Development

- The lockfile is `bun.lock`, in place of `package-lock.json`, and the scripts run on Bun
- `bun run measure` compares the compiled command with the source: what they print, and the time and the memory they take
- `bun run test:integration` runs the command's tests on the compiled command, and installs xray in a project

## 0.3.0 — 2026-12-30

### Breaking changes

- **A query about a file that was not scanned fails** — `--file`, `--dependents-of`, `--dependencies-of` and `--tests-for` print `No such file in the scan: <path>` on stderr and exit 1, with nothing on stdout. Before, they gave `{}` or `[]` and exited 0, as for a file that nothing imports. An empty path is such a path too, where it used to give the whole index

### Changes to the output

The fields and their types are the same. These lists hold more, or other paths, than before:

- **More files** — `.mjs`, `.cjs` and `.astro` files are listed by default. Files in a `.git` folder are no longer listed
- **`dependencies` and `dependents`** — they include the imports under Features below
- **A folder's index** — `./utils` is listed as `utils/index.ts` or whichever index the folder has, and `./util` as `util.js` when there is no TypeScript source, where they were kept as written and had no `dependents`
- **Every file a path may name** — TypeScript, Node and bundlers can each find another file for one path, and all of them are listed. With `x.ts` and `x.js` side by side, an importer of `./x` or `./x.js` is a dependent of both, where it was of one. The same goes for `x.d.ts` and `x.js`, for `x.ts` and `x.tsx`, and for the index files of a folder. The README says who finds what
- **`tests`** — besides the tests that have a file's name, it lists the tests that import the file, whatever they are called. `--tests-for` includes them
- **Paths through links** — an import through a link in the project is listed as the file it leads to
- **Order** — `dependents` is in alphabetical order on every system. `dependencies` is in the order of the source, with `new URL()` last

### Features

- **Imports by package name** — an import of a workspace package, such as `@scope/shared/rules`, is followed to its file, in `dependencies` and `dependents`. xray reads `workspaces` in `package.json`, `packages` in `pnpm-workspace.yaml` and `lerna.json`, with the patterns that Node's glob knows, dependencies on a folder such as `file:../shared`, those that rename a package such as `workspace:@scope/shared@*`, and links in `node_modules`. It follows the package's `exports`: `.`, subpaths, patterns, `null`, and every condition, wherever `default` stands among them; without `exports`, its main files and paths; and its `typesVersions`. A built file also stands for its source, by the `outDir` of the package's tsconfig, or in `src/` for `dist` and other folders that builds write. No install or build is needed
- **Aliases** — `paths` and `baseUrl` of the nearest `tsconfig.json` or `jsconfig.json` are followed, with what it extends, and so are the `#` names of `imports` in `package.json`
- **`.astro` files** — read by default, with Astro's own compiler: the code between the `---` lines, the expressions in the markup, and the scripts
- **Windows** — every path may be given with `\` or `/`, from the folder scanned or with a drive letter, and is printed with `/`, in warnings as well. Files, `package.json` and `pnpm-workspace.yaml` may start with a byte order mark
- **`.mjs` and `.cjs` files** — read by default, `.cjs` files as CommonJS
- **`import()`, `require()` and types by `import()`** — a fixed string in them counts as an import, and so does one in `module.require()`, `createRequire(…)()`, `require.resolve()`, `import.meta.resolve()`, the module mocks of Vitest, Jest and Node, and `new URL('./x.js', import.meta.url)`
- **Tests of a package** — `tests/`, `test/` and `spec/` are looked for in every folder that holds the file, so `packages/shared/tests/lerp.test.ts` is found for `packages/shared/src/lerp.ts`. `test/` is new among the default patterns. Custom `testPatterns` that start with a folder work the same way
- **Warnings when a list may be short** — xray says on stderr when an import has a computed path, names no file, names no package or alias that it knows, names a built file whose source it cannot find, or names a file outside the folder scanned; when the folder scanned is part of a larger project or `include` leaves part of it out; and when there are files that may import others and that it does not read, such as `.vue` files. The README lists what xray cannot see
- **Any path to a file** — a query takes an absolute path, a path through a link, and one with `..` in it, as the same file

### Fixes

- **One odd file no longer ends the scan** — a folder that cannot be read, a chain of thousands of members in generated code, or a file that xray fails to index is named in a warning, and the rest is read
- **Braces in the name of a file or folder** — each `{a,b}` in one doubled the time that its tests were looked for, so a file with 20 of them kept xray busy without end. Such a name now takes no longer than any other, and the tests of `{a,b}.js` are found. So are those of a name with `$&` in it
- **Files called `constructor.js`, `toString.js` or `__proto__.js`** — importing one of them, as `./constructor`, no longer ends the scan with a `TypeError`, and its `dependents` are listed
- **Imports with `\` that lead outside the folder scanned** — `./..\..\shared\env.js` is left out of `dependencies` and named in a warning, as with `/`, where it was listed as `src/../../shared/env.js`
- **Test patterns with very many lists** — a pattern in `testPatterns` whose lists in braces stand for more than 1000 patterns, such as ten times `{a,b}`, is refused with a message, where it could keep xray busy without end
- **Lists in lists in `testPatterns`** — `*.{test,{spec,check}}.js` finds each of the three names, where the inner list left broken ones
- **Tests of a file in the root** — they are listed as `main.test.js`, not `./main.test.js`
- **Test patterns with a folder between two `**/`** — a test found by `**/checks/**/*.js` is listed as `src/checks/rules.js`, not `src/checks//rules.js`
- **`include` and `exclude` as typed** — `./src`, `src/` and an absolute path mean `src`, where they matched nothing

### Dependencies

- **get-tsconfig** — reads `tsconfig.json` files and matches their aliases as TypeScript does. It brings one package, `resolve-pkg-maps`
- **yaml** — reads `pnpm-workspace.yaml`. It brings no others
- **@astrojs/compiler-rs** — reads `.astro` files, and is what Astro itself uses. It is by far the largest, about 7 MB, since it includes a program for the computer it is installed on. It is loaded only for `.astro` files

## 0.2.0 — 2026-12-06

### Breaking changes

- **Node.js 26 or later** — xray now requires Node.js 26 or later, and declares it in `package.json`'s `engines`, so npm warns before installing it on an older Node. 0.1.0 declared no Node.js version

### Features

- **TypeScript parsing** — `.ts`, `.tsx`, `.mts`, `.cts` and declaration files are parsed with `@babel/parser`. Before, a file with any type syntax failed to parse and was indexed as empty. JavaScript and JSX are still parsed with acorn. Decorators parse in both of TypeScript's modes. Some decorator forms that TypeScript accepts do not parse, and the file gets a warning; the README lists those found so far. `import defer` parses. A file with a syntax error gets a warning, as a JavaScript file does; xray does not type-check
- **Type-level exports** — `export type`, `export interface`, `export enum`, `export declare`, `export type { X }`, `export { type X }` and `export import X = …` are listed in `exports`, and `export type * from` in `reExports`. Overloaded and merged names are listed once
- **Type-only dependencies** — `import type`, `import { type X }`, `export type … from` and `import x = require()` count as dependencies
- **TypeScript resolution** — `./x` finds `x.ts`, `x.tsx` or `x.d.ts`; `./x.js` finds `x.ts` when there is no `x.js`; `./x.mjs` and `./x.cjs` find `x.mts` and `x.cts`. JavaScript importers get the same lookup, so in a mixed repository `./util` in a `.js` file can resolve to `util.d.ts`
- **Default extensions** — `.mts` and `.cts` are scanned by default, and the default test patterns find `.mts` and `.cts` tests

### Fixes

- **Destructured exports** — `export const { a, b: c } = obj`, `export const [d, , e = 1, ...f] = list` and nested patterns list the names they bind. Before, each such declarator was listed as `null`
- **Repeated imports** — a module imported more than once is listed once in `dependencies`, and the importer once in its `dependents`. Before, each import added another copy
- **Complete output through pipes** — `xray … | jq` received only the first 64–128 KiB of a large index, and JSON that would not parse, because xray exited before Node had finished writing to the pipe; a slow reader of stderr lost warnings the same way. xray now waits until what was written to stdout and stderr has flushed, however long the reader takes, and then exits at once as before, even if `xray.config.js` has left a timer or a server open. A reader that stops early (`xray … | head`) still ends xray quietly with its usual exit code, and exit codes are unchanged except in the cases below
  - xray waits whenever anything has fetched `process.stdout` or `process.stderr` once xray has started, even without writing to it, and always when code preloaded before it has made either one a plain value. It then waits for at least one tick however fast the reader, and it is still running while it waits: a signal then ends it as it would any process, and work that `xray.config.js` left pending may finish, so a timer, a `process.nextTick` callback, a promise or a stream of its own that throws, rejects, fails or exits can change the exit code, and one that writes can add to the output. Warnings that Node has queued by then are printed too, such as `MODULE_TYPELESS_PACKAGE_JSON` when the config uses `export default` in a package whose `package.json` has no `"type"`
  - A write by `xray.config.js` to stdout or stderr that fails, because the reader has gone or the descriptor refuses writes, now loses its output quietly, where 0.1.0 exited 1 with a stack trace if the config awaited anything after it
  - A stream that code preloaded with `--require` or `--import`, such as through `NODE_OPTIONS`, fetched before xray started is listened on only once something fetches it again, so a failed write to it before then can end xray with exit 1 and a stack trace while it waits, where 0.1.0 exited 0
  - If such code has made `process.stdout` or `process.stderr` non-configurable, xray leaves that stream alone, so its output can be cut as in 0.1.0, and a failed write to it while xray waits on the other stream can end xray with exit 1, where 0.1.0 exited 0
- **A failing `-o` says why** — when `-o` fails, for example into a missing directory, xray prints the error's message after its warnings, and exits 1 as it did. Node used to print a stack trace instead, which a slow reader of stderr lost, along with every warning that did not fit in the pipe
- **A failed scan says why** — the underlying error's message follows `Cannot scan directory: <dir>`, on a line of its own

### Dependencies

- **@babel/parser 8.1.3** — added for TypeScript files, and pinned to that version, on which the errors xray lets through and the warnings it prints were measured

## 0.1.0 — 2026-04-25

Initial release.

### Features

- **Module index generation** — scan a directory and produce a JSON map of every source file with exports, dependencies, dependents, test files, and line counts
- **TypeScript support** — scans `.js`, `.jsx`, `.ts`, and `.tsx` files by default
- **Export tracking** — named exports, default exports (`'default'`), and star re-exports (`reExports` field)
- **Dependency graph** — built in-house with acorn, no external dependencies beyond acorn/acorn-jsx
- **Reverse dependency lookup** — `dependents` field shows which files import each module
- **Test file discovery** — configurable via glob patterns (`testPatterns`), supports `tests/`, co-located, `__tests__/`, and `spec/` conventions
- **Query flags**:
  - `--file <path>` — single file detail
  - `--dependents-of <path>` — files that import a module
  - `--dependencies-of <path>` — modules imported by a file
  - `--transitive` — expand `--dependents-of` to full transitive closure
  - `--tests-for <path>` — all test files affected by a change (direct + transitive)
  - `--files-only` — output just file paths as a sorted JSON array
- **Output control** — `--compact`, `--pretty`, `-o <file>`, auto-detect TTY
- **Include/exclude** — `--include <dir>` (repeatable), `--exclude <dir>` (repeatable, merges with config)
- **Configuration** — `xray.config.js` with `extensions`, `exclude`, `include`, `testPatterns`
- **Deterministic output** — top-level keys sorted alphabetically, arrays sorted
- **Error handling** — unknown flags, conflicting query flags, nonexistent directories, and missing flag values all produce clear errors with exit code 1
- **Parse warnings** — malformed files reported on stderr, not silently swallowed
- **Configurable output** — injectable `output` singleton for log/error, with console and silent modes
