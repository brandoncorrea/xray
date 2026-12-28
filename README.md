# @bwawan/xray

Module index generator for JavaScript and TypeScript projects. Produces a JSON map of every source file with exports, dependencies, dependents, associated test files, and line counts.

Designed to help AI agents orient themselves in a codebase without reading every file.

## Installation

```bash
npm install -g @bwawan/xray
```

Requires Node.js 26 or later. This is new in 0.2.0, and a breaking change: 0.1.0 declared no Node.js version.

## Usage

```bash
# Scan current directory, output JSON to stdout
xray

# Scan a specific directory
xray backend/

# Write output to a file
xray backend/ -o index.json

# Show detail for a single file
xray backend/ --file src/handlers/feed.js

# Find all files that import a given module
xray backend/ --dependents-of src/db.js

# Find all direct and transitive dependents
xray backend/ --dependents-of src/db.js --transitive

# Find all test files affected by a change
xray backend/ --tests-for src/db.js

# Find all modules a given file imports
xray backend/ --dependencies-of src/db.js

# List just file paths (token-efficient for agents)
xray backend/ --files-only

# Scan only specific directories
xray backend/ --include src --include shared

# Exclude directories from scan
xray backend/ --exclude coverage --exclude dist
```

## Output Format

xray outputs a JSON object keyed by relative file path. Each entry contains:

| Field          | Type       | Description                                       |
|----------------|------------|---------------------------------------------------|
| `exports`      | `string[]` | Named and default exports (`'default'` for default), including TypeScript types and the names a destructuring export binds |
| `reExports`    | `string[]` | Star re-export sources (`export * from '...'`)     |
| `dependencies` | `string[]` | Modules this file imports (project-relative paths), including type-only imports, each listed once |
| `dependents`   | `string[]` | Files that import this module, each listed once    |
| `tests`        | `string[]` | Associated test files (by naming convention)       |
| `lines`        | `number`   | Total line count of the source file                |

Example output:

```json
{
  "src/handlers/feed.js": {
    "exports": ["feedHandler"],
    "reExports": [],
    "dependencies": ["src/db/instance.js", "src/shared/index.js"],
    "dependents": ["src/routes.js"],
    "tests": ["tests/handlers/feed.test.js"],
    "lines": 32
  },
  "src/db/instance.js": {
    "exports": ["db", "query"],
    "reExports": [],
    "dependencies": [],
    "dependents": ["src/handlers/feed.js", "src/handlers/auth.js"],
    "tests": ["tests/db/instance.test.js"],
    "lines": 18
  }
}
```

## TypeScript

xray parses `.ts`, `.tsx`, `.mts` and `.cts` files, and declaration files (`.d.ts`, `.d.mts`, `.d.cts`), with `@babel/parser`. JavaScript and JSX are parsed with acorn, as before. The output has the same fields for both.

- **Syntax** — type annotations and generics, `satisfies`, `as` and `as const`, enums, namespaces, abstract classes, parameter properties, overloads, `accessor` fields, `declare`, decorators, `import defer`, and `import x = require()`. `.tsx` files may contain JSX. `.ts`, `.mts` and `.cts` files read `<T>value` as a type assertion.
- **Decorators** — TypeScript has two decorator modes: experimental decorators, which include parameter decorators, and standard decorators. `@babel/parser` reads decorators in one of two modes too, legacy and standard, and xray tries both, without looking at tsconfig. It parses a file in legacy mode first. If that parse fails, it parses the file again in standard mode.

  A file needs standard mode when legacy mode cannot read it. The causes found so far:

  - A decorator after `export` and before `class`, as in `export @logged class Job {}` or `export @logged abstract class Task {}`. Legacy mode does read one after `export default`, as in `export default @logged class {}`, and one before `export`, as in `@logged export class Job {}`.
  - A decorated computed member, as in `@logged [key] = 1` or `@logged [Symbol.iterator]() {}`. Legacy mode reads `@logged [key]` as the decorator `logged[key]`, which then has to decorate what follows, and fails when it cannot. With a modifier between, as in `@logged static [key] = 1`, it reads the decorator as written.

  A file that neither mode reads gets a warning, which names the file and the line and column of Babel's error, and an empty entry, as a file with a syntax error does. xray does not index part of the file.

  Each form below is valid TypeScript, yet neither mode reads a file that has it where the line says. These are the forms found so far with `@babel/parser` 8.1.3, not a proof that there are no others:

  - A decorator between `export default` and `abstract`, as in `export default @logged abstract class Task {}`, in any file. Write the decorator before `export`: `@logged export default abstract class Task {}`.
  - A decorator directly before `declare class` or `declare abstract class`, as in `@logged declare class Job {}` or `export @logged declare class Job {}`, in any file. If the class is exported, write the decorator before `export`: `@logged export declare class Job {}`.
  - A decorator on a rest parameter, as in `constructor(@inject ...deps: unknown[])`, which experimental decorators allow, in any file. Parentheses do not help; xray reads the file only without that decorator.
  - A non-null assertion in a decorator, as in `@x!.y` or `@x!()`, in a file that needs standard mode. Wrap the whole decorator in parentheses: `@(x!.y)`, `@(x!())`.
  - Type arguments without a call, as in `@typed<Job>` before `export class Queue {}`, in a file that needs standard mode. Wrap the decorator in parentheses: `@(typed<Job>)`.
- **Errors** — a file with a syntax error gets a warning and an empty entry, as a JavaScript file does. Babel's parser accepts a few forms that TypeScript's parser rejects, such as `export declare @logged class Job {}`, and indexes them. xray is not a type checker: a file that TypeScript rejects only when it type-checks, such as one with a type error or a `let` declared twice, may be indexed without a warning.
- **Exports** — type-level exports are listed with the others: `export type`, `export interface`, `export enum`, `export declare …`, `export type { X }`, `export { type X }` and `export import X = …`. A named re-export such as `export type { X } from './x'` lists `X`, as `export { X } from './x'` does. `export type * from './x'` is a star re-export. A name exported by several overloads or merged declarations is listed once.
- **Dependencies** — type-only imports count: `import type { X } from`, `import { type X } from`, `export type … from`, and `import x = require('./x')`.
- **Resolution** — a relative specifier that names an existing file is kept as written. Otherwise xray looks for the TypeScript source, in TypeScript's order:

  | Specifier    | Looks for, in order                |
  |--------------|------------------------------------|
  | `./lerp`     | `lerp.ts`, `lerp.tsx`, `lerp.d.ts` |
  | `./lerp.js`  | `lerp.ts`, `lerp.tsx`, `lerp.d.ts` |
  | `./lerp.jsx` | `lerp.tsx`, `lerp.ts`, `lerp.d.ts` |
  | `./lerp.mjs` | `lerp.mts`, `lerp.d.mts`           |
  | `./lerp.cjs` | `lerp.cts`, `lerp.d.cts`           |

  If none of them exists, the specifier is kept as written.

  JavaScript importers get the same lookup. In a repository that mixes the two, `./util` in a `.js` or `.jsx` file resolves to a `util.ts`, `util.tsx` or `util.d.ts` beside it, even when `util.js` is there too. Before TypeScript support, `./util` was kept as written.

Not covered:

- A directory specifier such as `./utils` is not resolved to `./utils/index.ts`, just as it is not resolved to `./utils/index.js`.
- Bare specifiers (`@scope/package`, including workspace packages) and tsconfig `paths` aliases are not resolved and are left out of `dependencies`, as they are for JavaScript. In a monorepo, `--dependents-of` therefore does not see importers in other packages.
- `export = value` is not listed in `exports`.
- Some decorator forms that TypeScript accepts do not parse. **Decorators** above lists those found so far.

## Options

| Flag                        | Description                                          |
|-----------------------------|------------------------------------------------------|
| `[dir]`                     | Root directory to scan (default: `.`)                |
| `-o, --output <file>`       | Write JSON to a file instead of stdout               |
| `--file <path>`             | Show detail for a single source file                 |
| `--dependents-of <path>`    | List files that import the given module               |
| `--transitive`              | Expand `--dependents-of` to full transitive closure   |
| `--tests-for <path>`        | List test files for target and its transitive dependents |
| `--dependencies-of <path>`  | List modules imported by the given file               |
| `--files-only`              | Output only file paths as a JSON array               |
| `--include <dir>`           | Scan only this directory (repeatable)                |
| `--exclude <dir>`           | Skip directory during scan (repeatable)              |
| `--compact`                 | Force compact (single-line) JSON output              |
| `--pretty`                  | Force pretty-printed JSON output                     |
| `--help, -h`                | Show help message                                    |
| `--version, -v`             | Show version                                         |

`--file`, `--dependents-of`, `--dependencies-of`, and `--tests-for` are mutually exclusive query flags. Only one may be used per invocation.

## Exit Codes

| Code | Meaning                                |
|------|----------------------------------------|
| `0`  | Success                                |
| `1`  | Error (unknown flags, conflicting queries, or bad directory) |

A reader that stops before the end of what xray writes to stdout or stderr, such as `xray … | head`, does not change the exit code: xray ends quietly with the code it would have had anyway, `0` after a successful scan. This does not hold for `-o` with a device such as `/dev/stdout`: if the reader behind it stops early, the write fails with `EPIPE`, and xray prints the error and exits `1`.

Whenever anything, xray or `xray.config.js`, has fetched `process.stdout` or `process.stderr`, even without writing to it, xray waits until what was written there has been taken, and at least one tick however fast the reader. It is still running while it waits: a signal ends it as it would any process, and work left pending by `xray.config.js`, such as a timer, a `process.nextTick` callback, a promise or a stream of its own, may finish, so one that throws, rejects, fails or exits changes the exit code.

## Configuration

xray looks for `xray.config.js` in the scan directory. The config file should export a default object with any of the following fields:

| Field          | Type       | Default                              | Description                      |
|----------------|------------|--------------------------------------|----------------------------------|
| `extensions`   | `string[]` | `['.js', '.jsx', '.ts', '.tsx', '.mts', '.cts']` | File extensions to scan |
| `exclude`      | `string[]` | `[]`                                 | Directories to exclude           |
| `include`      | `string[]` | `[]`                                 | Directories to include (all if empty) |
| `testPatterns` | `string[]` | `['tests/**/*.{test,spec}.*', ...]`  | Glob patterns for test file discovery |

Example:

```js
export default {
  extensions: ['.js', '.jsx'],
  exclude: ['coverage', 'dist'],
  include: ['src', 'shared']
}
```

CLI flags override config values: `--include` replaces config `include`, `--exclude` merges with config `exclude`.

**Note:** xray executes `xray.config.js` via dynamic `import()`. Only scan directories you trust.

## Examples

### Full project scan

```bash
xray backend/
```

Scans all JavaScript/TypeScript files under `backend/` and prints the full index to stdout.

### Write index to a file

```bash
xray backend/ -o xray-index.json
```

### Find what imports a module

```bash
xray backend/ --dependents-of src/db/instance.js
```

Returns the subset of the index showing only files that depend on `src/db/instance.js`. Useful for understanding the blast radius of a change.

### Find all transitive dependents

```bash
xray backend/ --dependents-of src/db/instance.js --transitive
```

Walks the full reverse dependency graph. If A imports B imports C, `--dependents-of C --transitive` returns both B and A.

### Find what a module imports

```bash
xray backend/ --dependencies-of src/handlers/feed.js
```

Returns the full index entry for that file. Useful for tracing data flow.

### Single file detail

```bash
xray backend/ --file src/handlers/feed.js
```

Returns the full index entry for one file: its exports, dependencies, dependents, tests, and line count.

### List files only

```bash
xray backend/ --files-only
```

Returns a sorted JSON array of file paths. Token-efficient for agents that just need to orient before drilling into specific files.

## Gas Town Integration

xray is built for AI agent workflows in Gas Town. Agents use xray to:

- **Orient quickly** -- scan an unfamiliar codebase and understand its module structure without reading every file.
- **Scope changes** -- before modifying a module, check `--dependents-of` to understand what will be affected.
- **Find tests** -- `--tests-for` returns all test files affected by a change, including tests for transitive dependents.
- **Trace dependencies** -- `--dependencies-of` shows the import chain, helping agents understand data flow and module boundaries.
- **Estimate effort** -- the `lines` field gives a quick sense of module size before committing to read it.
- **Minimize tokens** -- `--files-only` returns just file paths for quick orientation before targeted queries.

Typical agent workflow:

```bash
# 1. Orient: what files are in this project?
xray backend/ --files-only

# 2. Before changing a file, check its blast radius
xray backend/ --dependents-of src/db/instance.js --transitive

# 3. After changes, run only affected tests
xray backend/ --tests-for src/db/instance.js
```

This replaces ad-hoc `grep` and `find` commands with structured, reliable module metadata.

## Development

### Setup

    # Install Node
    brew install node

    # Install Dependencies
    npm install

### Useful Commands

    # Run tests once
    npm run test

    # Run tests (auto)
    npm run test:watch

    # Run test coverage
    npm run test:coverage

    # Run mutation tests
    npm run mutate

    # Dry Run mutation tests
    npm run mutate:dry


### Release

1. Run tests: `npm test`
2. Run mutation tests: `npm run mutate`
3. Update version in `package.json`
4. Update `CHANGELOG.md`
5. Tag: `git tag vx.x.x`
6. Push: `git push && git push --tags`
7. Publish: `npm publish --access public`

## License

MIT
