# Changelog

All notable changes to xray are documented in this file.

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
