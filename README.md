# @bwawan/xray

Module index generator for JavaScript, TypeScript and Astro projects. Produces a JSON map of every source file with exports, dependencies, dependents, associated test files, and line counts.

Designed to help AI agents orient themselves in a codebase without reading every file.

## Installation

xray runs on [Bun](https://bun.com) 1.5 or later, on Linux, macOS or Windows, and no longer on Node.js.

Install it from this repository, with Bun and Git. npm has only `@bwawan/xray` 0.1.0, an old version that runs on Node.js. The package called `xray` there is something else.

### In a project

Add it as a development dependency, by a commit or a tag of this repository, and start it there as `bun xray`:

```bash
bun add --dev github:brandoncorrea/xray#<commit>
```

Everyone who works on the project then has the same xray. For a new version, give the same command with another commit.

### For yourself, in every folder

Build the compiled command, one file that needs neither Bun nor `node_modules` to run, and put it in a folder on your `PATH`, such as `~/.local/bin`:

```bash
git clone https://github.com/brandoncorrea/xray.git
cd xray
bun install --frozen-lockfile
bun run build
mkdir -p ~/.local/bin
install -m 755 dist/xray ~/.local/bin/xray
```

For a new version, the newest on `master`, go back to that clone, and replace the command:

```bash
git pull
bun install --frozen-lockfile
bun run build
install -m 755 dist/xray ~/.local/bin/xray
```

To go back to an earlier one, take its commit in place of `git pull`, with `git switch --detach <commit>`, and do the rest as above. Versions up to 0.3.0 have no compiled command. Before the next `git pull`, return with `git switch master`.

On Windows the build writes `dist\xray.exe`. Make the folder and copy the command there in PowerShell. Windows does not replace a program while it runs.

```powershell
New-Item -ItemType Directory -Force $HOME\.local\bin
Copy-Item dist\xray.exe $HOME\.local\bin\xray.exe
```

### The compiled command

It gives the same output as the source, for the kind of computer it is built on. Bun compiles xray to machine code when it builds it, ahead of time. So, on Linux, a project of a hundred files takes 0.1 seconds where the source takes 0.4, and one of 3,000 takes a third of the processor's time and half the memory, in about the same 4 seconds. On tens of thousands of files the source is the quicker one: 85 seconds against 102 for 68,000, in one run of each. Bun itself is in the file, so it takes about 160 MB.

Bun calls compiling ahead of time experimental. `bun run measure <folder>` builds the command, and compares its output and what it takes with the source, on your own project.

**Built-in objects are read-only in it.** Neither an `xray.config.js` nor a package that it imports can replace or remove most of what is built into JavaScript and Bun, such as `Array.prototype.push`, or add anything to `Object.prototype`. When one tries, xray prints the error, with the place of the change, and exits `1`. Take the change out, or start xray from its source, as `bun xray` [in a project](#in-a-project) that has it, which allows it. Adding a method of its own to another built-in object, such as `Array.prototype.last`, works. A change made with `Reflect`, or in a `try` that catches the error, fails without a word from xray.

To read `.astro` files, it unpacks Astro's compiler, 7 MB, into the temporary folder, once for all runs.

### What it reads from the folder it starts in

`xray` starts Bun with `--no-env-file`, so what a project has in its `.env` files does not reach xray, its config or what they print. The compiled command does not read them either. If you start the source by its path, give Bun the flag yourself: `bun --no-env-file src/cli.js`.

Bun also reads the `bunfig.toml` of the folder that the source is started in, and runs what its top-level `preload` names before xray. The compiled command does not.

On Linux and macOS, `xray` is started by `env -S`, which the `env` of BusyBox, as in Alpine Linux, does not have. Install the one of GNU coreutils there, or build the compiled command.

## Usage

Run xray at the root of the project, or give it that folder: it reads only the files in the folder it is given, so a file elsewhere that imports one of them is not listed.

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

On Windows, any path you give may have `\` or `/`, and may start with a drive letter. xray prints every path with `/`, on every system.

## Output Format

xray outputs a JSON object keyed by relative file path. Each entry contains:

| Field          | Type       | Description                                       |
|----------------|------------|---------------------------------------------------|
| `exports`      | `string[]` | Named and default exports (`'default'` for default), including TypeScript types and the names a destructuring export binds |
| `reExports`    | `string[]` | Star re-export sources (`export * from '...'`)     |
| `dependencies` | `string[]` | Modules this file imports (project-relative paths), including type-only imports, each listed once. Packages from elsewhere are left out |
| `dependents`   | `string[]` | Files that import this module, each listed once    |
| `tests`        | `string[]` | Test files that have its name or that import it    |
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

## Imports

These count as an import of a file, in JavaScript, TypeScript and Astro alike, wherever in the file they are:

- `import … from './x'`, `import './x'`, `export … from './x'`, and `import x = require('./x')`
- `import('./x')`, `require('./x')`, `require.resolve('./x')` and `import.meta.resolve('./x')`
- a type written as `import('./x').Name` or `typeof import('./x')`
- `module.require('./x')`, and `createRequire(import.meta.url)('./x')`
- a mock: `vi.mock('./x')`, `jest.mock('./x')` and `mock.module('./x')`, and the functions beside them that take a module's name, such as `vi.importActual('./x')` and `jest.requireActual('./x')`
- `new URL('./x.js', import.meta.url)`, when it names a JavaScript or TypeScript file that exists
- `<script src="./x.ts">` in an `.astro` file

The path must be a fixed string. For `import(name)`, `` import(`./${name}.js`) ``, `import.meta.glob('./*.js')` and `require.context('./pages')`, xray says on stderr where they are. It says so of a `new URL()` too when its path ends as a script's does, as in `` new URL(`./${name}.js`, import.meta.url) ``.

### Which file a path names

Which file `./x` names depends on who reads it: TypeScript, Node, or a bundler with settings of its own. xray cannot tell which of them reads your project, so it looks as each of them does, and lists every file that any of them finds. When there is only one, as in most projects, that is the one listed.

- **TypeScript** takes the extension for a hint, and looks for the source first. `./x` is `x.ts`, `x.tsx`, `x.d.ts`, `x.js` or `x.jsx`, and so is `./x.js`, in that order. `./x.jsx` is the same with `x.tsx` and `x.jsx` before the others. `./x.mjs` is `x.mts`, `x.d.mts` or `x.mjs`, and `./x.cjs` likewise. For `./x.css` it reads `x.d.css.ts`.
- **Node** takes the path as it is, and `require()` adds `.js` or `.json`.
- **Bundlers** take the path as it is, or a TypeScript source for the JavaScript it names. To `./x` they add an extension, and which goes first is a setting. So each of `x.ts`, `x.tsx`, `x.js`, `x.jsx`, `x.mjs`, `x.cjs`, `x.mts`, `x.cts` and `x.json` that exists is listed.

So with `x.ts` and `x.js` side by side, as when a project compiles in place, an importer of `./x` or `./x.js` is a dependent of both. A path to a `.ts` file that exists is that file alone.

When no file has the name, `./x` may be a folder, and `./x/`, `.` and `..` always are. Then it is the main file that its `package.json` names, or else its `index`. For TypeScript that is `types` or `typings`, or else `main`; for Node `main`; and for bundlers any of those, `module`, `browser` and `source`. A package whose `package.json` has only `types` is thus that declaration and its `index.js`.

A query or a fragment is left off, so `./x.svg?raw` is `x.svg`, and `%20` stands for a space.

The path may also be absolute, or a `file:` URL. A path through a link is listed as the file it leads to, as Node does it, and as the link too when that is itself a file in the index. A path that names no file is listed as it is written, and xray warns about it.

### Aliases

A name that is no path is looked up in the order TypeScript has:

1. In the `paths`, and then the `baseUrl`, of the `tsconfig.json` or `jsconfig.json` nearest to the importing file, by TypeScript's rules, with what that config `extends`. When it refers to other configs beside it, as `tsconfig.json` often does to `tsconfig.app.json`, theirs hold as well.
2. In the `imports` of its own `package.json`, for a name that starts with `#`, by the rules for `exports` below.
3. Among the packages.

Node knows no aliases of a `tsconfig.json`. So when a package of the project has the name as well, the JavaScript that Node finds in it is listed too.

An alias that only a bundler's configuration has is not followed, and gets a warning. Give it to TypeScript as well, in `paths`. A config that extends a package that is not installed gets a warning too, and is read without it. So does one that reaches others by `extends` in thousands of ways, which nobody writes by hand.

### Packages of a workspace

An import by package name, such as `@scope/shared/rules`, is followed to the file when the package is part of the project. xray looks from the importing file's folder up, as Node does, for:

- the package the file is in, by its own name
- a link in `node_modules` that leads to a folder of the project
- a dependency that names a folder: `"shared": "file:../shared"`, or the same with `link:`, `portal:`, `workspace:` or nothing before the path
- a dependency that gives a workspace package another name: `"shared": "workspace:@scope/shared@*"`, or the same with `npm:`
- a workspace: `workspaces` in `package.json`, as a list or as `{ "packages": [...] }`, `packages` in `pnpm-workspace.yaml`, or `packages` in `lerna.json`. A pattern with `!` takes packages away. The patterns are those of Node's glob: `*`, `?`, `[a-z]`, `**` for any number of folders, lists as in `{apps,libs}` and `{1..9}`, and the groups `@(a|b)`, `?(a)`, `*(a)`, `+(a)` and `!(a)`. `*` and `**` find no hidden folder and no link, and nothing in `node_modules` is found. A few odd ones differ from Node: `!(web)*` is any name that does not begin with `web`. The lists in braces of a workspace may stand for 50,000 characters together, such as 2500 patterns of 20. A pattern whose lists go beyond that is left out with a warning, and after ten of those, all others with lists are too. xray also counts the steps it takes to read the patterns and look for the folders, and stops when they are too many, as with thousands of patterns such as `**/x*{1..4600}` in a thousand folders, or with a list of more than some 400,000 characters: that pattern and all after it are left out with the same warning

No package manager needs to have run. A workspace package's name always means that package, even if a `package.json` asks for a version of it that the registry would supply. When two packages of a workspace have one name, the files of both are listed.

The package's `exports` then give the file, by the rules of Node and TypeScript: the `.` entry, subpaths, patterns such as `./*` with the most specific first, `null` to shut a path out, conditions and arrays. What `exports` leaves out is not followed, and gets a warning. A package without `exports` gives any file in it by its path, and stands for its main files or its `index`, as a folder does. `typesVersions` are followed in both, whatever version of TypeScript they ask for.

One import can name several files:

- Node takes the first condition that holds, but which ones hold depends on who runs the code. xray follows them all, and lists each file that exists. With `{ "browser": "./web.js", "default": "./node.js" }`, an importer is a dependent of both. A condition after `default` counts too, since TypeScript goes on to it when `default` names no file; so does each entry of an array.
- When a build writes the file, its source is listed too, whether or not the package has been built: `src/rules.ts` for `./dist/rules.js`. xray finds it as TypeScript does, by `outDir` or `declarationDir` and `rootDir` in any `tsconfig*.json` of the package. For other build tools, it takes `dist`, `build`, `lib`, `out`, `types`, `esm`, `cjs` and `es` for folders made from `src/`, and `dist`, `build` and `out` for ones made from the package's own folder as well. `rules.min.js` is taken for made from `rules`, and so on up to nine endings. When it finds no source, xray warns, before the build as after it. In a package without `src/`, `lib`, `types`, `esm`, `cjs` and `es` may hold the sources themselves, and get no warning.

### When a list may be short

xray says on stderr, in a line for each reason, when `dependencies`, `dependents` or `tests` may leave something out:

- a folder, a file, a `package.json`, a `pnpm-workspace.yaml` or a `tsconfig.json` cannot be read in full. It is named, and the scan goes on
- an import has a computed path
- an import names no file, or one that the package's `exports` leave out
- an import names a file that a build writes, and xray cannot find what it is made from
- an import names no alias that xray knows, and no package that a `package.json` in the file's folder or above asks for
- an import names a file outside the folder scanned
- the folder scanned is part of a git repository, a workspace or a package that holds more
- `include` leaves part of the folder out
- there are files that may import others and that xray does not read: `.vue`, `.svelte`, `.mdx` and `.marko`, and any script that `extensions` leaves out. It says how many there are of each kind

`--files-only` without a query gives only the first of these.

xray cannot see, and does not warn about:

- files that `exclude` leaves out, `.html` files, and scripts without an extension. What they import is not counted
- a file run by its path, as in `spawn('node', ['src/cli.js'])` or a script in `package.json`, and a file that a tool's configuration names
- imports in comments, such as JSDoc's `@type {import('./x').Name}` and `/// <reference path="./x.d.ts" />`
- `require()` under another name, `declare module './x'`, and `importScripts('./x.js')` in a worker
- a `new URL()` with a computed path that does not end as a script's does
- files for one platform beside the file imported, such as `Button.web.tsx` and `Button.native.tsx` for `./Button`
- a package's name in a file with no `package.json` in its folder or above, as in a Deno project, where nothing that xray reads says which packages there are
- packages that only their versions join: no workspace, no link in `node_modules`, and no path in a `package.json`

Two more get the warning that they name no file: an import through a folder mapping that ends in `/` in a package's `exports`, and one that TypeScript finds by `rootDirs`.

And two get the warning that they name no package, until the package manager has linked them in `node_modules`: an import of a workspace package whose own folder is a link to another, and one of the root package of a workspace, which pnpm allows, by its name.

### Tests

`tests` lists the files that match `testPatterns` (see [Configuration](#configuration)) and either have the file's name or import it. By name, a pattern such as `tests/**/` stands for the `tests` folder of any folder that holds the file, so the test of `packages/shared/src/math/lerp.ts` may be in `packages/shared/tests/math/`, `packages/shared/src/math/tests/` or `tests/packages/shared/src/math/`. A folder there mirrors the folders of the source, without `src/`.

`--tests-for` gives the tests of the file and of everything that depends on it, so it includes each test that reaches the file through others.

## TypeScript

xray parses `.ts`, `.tsx`, `.mts` and `.cts` files, and declaration files (`.d.ts`, `.d.mts`, `.d.cts`), with `@babel/parser`. JavaScript and JSX are parsed with acorn: `.cjs` files as CommonJS, and the others as modules. The output has the same fields for both.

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
- **Resolution** — [Which file a path names](#which-file-a-path-names) says how a path leads to a `.ts` file. JavaScript importers get the same lookup: in a repository that mixes the two, `./util` in a `.js` file is `util.ts`, and `util.js` as well when both are there.

  xray's tests check its resolver against TypeScript's own and Node's, over workspaces drawn at random. What either finds in the project, xray must find.

Not covered:

- `export = value` is not listed in `exports`. Nor is what a CommonJS file exports with `module.exports` or `exports.name`.
- Some decorator forms that TypeScript accepts do not parse. **Decorators** above lists those found so far.

## Astro

xray reads `.astro` files with Astro's own compiler, `@astrojs/compiler-rs`: the code between the `---` lines, the expressions in the markup, and the scripts. The component is listed in `exports` as `default`, after the names that its code exports. The compiler is a program built for each kind of computer. Where there is none, xray says so once and counts the `.astro` files it has not read, and all other files are read as usual.

## Options

| Flag                        | Description                                          |
|-----------------------------|------------------------------------------------------|
| `[dir]`                     | Root directory to scan (default: `.`). Only files in it are read, so give the root of the project |
| `-o, --output <file>`       | Write JSON to a file instead of stdout               |
| `--file <path>`             | Show detail for a single source file. This path and those below start from `[dir]`, or are absolute |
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
| `1`  | Error (unknown flags, conflicting queries, a bad directory, a query about a file that was not scanned, output that cannot be written, or an error in `xray.config.js`) |

A query about a file that nothing imports gives `{}` or `[]` and exits `0`. For a path that is not in the scan, xray prints nothing on stdout, says so on stderr and exits `1`.

A reader that stops before the end of what xray writes to stdout or stderr, such as `xray … | head`, does not change the exit code: xray ends quietly with the code it would have had anyway, `0` after a successful scan. This does not hold for `-o` with a device such as `/dev/stdout`: if the reader behind it stops early, the write fails with `EPIPE`, and xray prints the error and exits `1`.

When the output cannot be written for another reason, as on a full disk, xray says so on stderr and exits `1`.

xray ends once all that it and `xray.config.js` have written to stdout and stderr by then has been taken, however slow the reader, and does not wait for what the config leaves running, such as a timer or a server. That may go on while xray waits for the reader, though on Windows nothing does until somebody reads:

- An error that it throws, or a promise that it lets fail, is printed on stderr, and xray exits `1` with its output whole.
- An exit code that it sets with `process.exitCode` is the one xray exits with, unless xray itself fails.
- What it writes comes after the output, and its end may be lost. Only what it prints with `console.log` may land in the middle.
- A `process.exit()` ends xray at once, and the rest of the output is lost. So does a signal.

## Configuration

xray looks for `xray.config.js` in the scan directory. The config file should export a default object with any of the following fields:

| Field          | Type       | Default                              | Description                      |
|----------------|------------|--------------------------------------|----------------------------------|
| `extensions`   | `string[]` | `['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.astro']` | File extensions to scan |
| `exclude`      | `string[]` | `[]`                                 | Directories to exclude, besides `node_modules` and `.git` |
| `include`      | `string[]` | `[]`                                 | Directories to include (all if empty) |
| `testPatterns` | `string[]` | `*.test.*` and `*.spec.*` in `tests/`, `test/` or beside the file, and any script in `__tests__/` or `spec/` | Glob patterns for test file discovery: `**/`, `*` and `{a,b}`. The lists in one may stand for 1000 patterns at most |

Example:

```js
export default {
  extensions: [".js", ".jsx"],
  exclude: ["coverage", "dist"],
  include: ["src", "shared"]
}
```

CLI flags override config values: `--include` replaces config `include`, `--exclude` merges with config `exclude`.

A file that `include` or `exclude` leaves out is not read, so it is missing from the `dependents` of what it imports. Exclude what a build writes, and folders that hold other checkouts of the project, but not scripts or tests.

**Note:** xray executes `xray.config.js` via dynamic `import()`. Only scan directories you trust. In [the compiled command](#the-compiled-command), most built-in objects are read-only to it.

## Examples

### Full project scan

```bash
xray backend/
```

Scans all JavaScript, TypeScript and Astro files under `backend/` and prints the full index to stdout.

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
- **Know what is missing** -- read stderr too. It says when a list may be short, and why.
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

Install [Bun](https://bun.com) 1.5 or later, and then the packages:

    bun install --frozen-lockfile

### Useful Commands

    # Run xray as it is here
    bun --no-env-file src/cli.js

    # Run tests once
    bun run test

    # Run the command's tests on the compiled command, and install xray in a project
    bun run test:integration

    # Run tests (auto)
    bun run test:watch

    # Run test coverage
    bun run test:coverage

    # Run mutation tests
    bun run mutate

    # Dry Run mutation tests
    bun run mutate:dry

    # Check the code style
    bun run check

    # Fix the code style
    bun run lint:fix

    # Build the compiled command, dist/xray
    bun run build

    # Compare the compiled command with the source: output, time and memory
    bun run measure

`bun test`, without `run`, starts Bun's own test runner, which these tests are not for.

### Release

1. Run tests: `bun run test` and `bun run test:integration`
2. Run mutation tests: `bun run mutate`
3. Update version in `package.json`
4. Update `CHANGELOG.md`
5. Tag: `git tag vx.x.x`
6. Push: `git push && git push --tags`
7. Publish: `bun publish --access public`

## License

MIT
