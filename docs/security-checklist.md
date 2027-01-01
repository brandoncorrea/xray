# Security Checklist

Audit guide for xray. Work through this checklist when reviewing changes that touch the config file, the files xray reads or writes, or its dependencies.

## The Core Principle

xray is a command-line tool that runs with its user's own permissions. It reads source files, and writes only the index it is asked for. **It never runs the code it scans.** The one exception is `xray.config.js` in the scanned directory, which it executes: so scanning a directory means trusting its config.

## 1. Config File Loading

`loadConfig` runs `xray.config.js` through dynamic `import()`. That is by design, as with `vite.config.js`, and the README warns of it.

- [ ] The config is only ever looked for in the directory being scanned, never in a directory above it or in one named by a source file
- [ ] The README's warning, "Only scan directories you trust", stays
- [ ] Nothing else from the scanned directory is imported, required or evaluated

### Red Flag

If any code path runs a scanned file — `import()`, `require`, `eval`, `new Function` or a child process — that is a **critical finding**. Source files are parsed, never run.

## 2. Reading Source Files

- [ ] A file that doesn't parse gives a warning and the scan goes on: no crash, and no missing output for the other files
- [ ] An import that leads outside the scanned directory is left out of `dependencies` and named in a warning, and the file it names is not read. `reExports` lists each star source as it is written
- [ ] To follow imports, xray also reads `package.json`, `tsconfig.json` and the like, workspace lists, and what a `tsconfig.json` extends. Some of them are outside the scanned directory. They are read as data, and never run
- [ ] A symbolic link to a file is read, even when the file is outside the scanned directory. The scan doesn't go into a link to a directory, but an import through one is followed to its file, and is listed by the path in the scanned directory
- [ ] No regular expression or pattern expansion runs slowly on a long or hostile file name, pattern or line. The name of a file, folder or package never becomes part of a pattern. The patterns of a workspace and of `testPatterns` are matched by xray itself, never by a regular expression made from them or by a glob library, whose time can double with each `*`: `sequenceMatching.js` looks at each element of a pattern once at most for each character, `folderPatterns.js` takes all patterns that a list stands for through the folders together, with each folder once at each place in them, and `braceLists.js` gives those patterns one by one, so that whoever takes them can stop. What costs time or memory for a workspace is counted where it is spent: reading a pattern, each look at a character, each place that is copied, each folder at a place, and what is asked of the disk and kept of it. `workspace.js` stops at a limit. A new kind of pattern keeps to that, and so does a new loop
- [ ] A file that others lead to in many ways, as a `tsconfig.json` can by `extends`, is worked through once

## 3. Writing Output

- [ ] xray writes to stdout, stderr and the file given to `-o`, and nowhere else
- [ ] The path for `-o` comes from the command line, never from the config or a scanned file
- [ ] The index is made with `JSON.stringify`, never by joining strings
- [ ] The index holds names, paths and line counts, never the contents of a file

## 4. Dependencies

| Package | Purpose |
|---------|---------|
| `acorn`, `acorn-jsx` | Parse JavaScript and JSX |
| `@babel/parser` | Parse TypeScript |
| `@astrojs/compiler-rs` | Parse `.astro` files. It is a compiled program, loaded for the first such file |
| `get-tsconfig` | Read `tsconfig.json` files and match their aliases. Its version is exact, since `tsconfigCache.js` relies on how it uses its cache |
| `yaml` | Read `pnpm-workspace.yaml` |

- [ ] Run `bun audit` before each release
- [ ] No unused dependencies in `package.json`
- [ ] `vitest`, `@vitest/coverage-v8`, `typescript` and `@bwawan/mutagen` stay in `devDependencies`, so users don't install them

## Severity Levels

- **Critical** — Runs code from a scanned file other than the config, or writes anywhere it wasn't asked to
- **High** — The index holds file contents, or a hostile file makes xray hang
- **Medium** — One bad file stops the scan of the others
- **Low** — Best practice improvements, such as an outdated dependency with no known vulnerability
