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
- [ ] An import that leads outside the scanned directory is left out of `dependencies`, and the file it names is not read. `reExports` lists each star source as it is written
- [ ] A symbolic link to a file is read, even when the file is outside the scanned directory. A link to a directory is not followed
- [ ] No regular expression or pattern expansion runs slowly on a long or hostile file name, pattern or line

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

- [ ] Run `npm audit` before each release
- [ ] No unused dependencies in `package.json`
- [ ] `vitest`, `@vitest/coverage-v8` and `@bwawan/mutagen` stay in `devDependencies`, so users don't install them

## Severity Levels

- **Critical** — Runs code from a scanned file other than the config, or writes anywhere it wasn't asked to
- **High** — The index holds file contents, or a hostile file makes xray hang
- **Medium** — One bad file stops the scan of the others
- **Low** — Best practice improvements, such as an outdated dependency with no known vulnerability
