# Testing Setup

Testing conventions for xray. For general testing philosophy, see `/docs/testing-standards.md`.

## Framework

Vitest with ESM, configured in `vitest.config.js`. Its globals are off, so import what you
use from `vitest`. `tests/setup.js` silences xray's output for every test; a test of what is
printed spies on `output` or passes its own `write` to `main`.

## File Organization

`src/` is flat, and so is `tests/`. A test file is named for the module it tests. Among others:

```
src/
  args.js
  cli.js                        ← the entry point: hands the process to cli-core.js
  cli-core.js
  filter.js
  graph.js
  parser.js
  resolveImports.js
  scan.js
  testFiles.js
tests/
  args.test.js
  cli.test.js
  cli-core.test.js              ← flags, queries, errors and exit codes, through main and run
  cli-core-sort.test.js         ← the order of the output
  cli-pipe.test.js              ← the real command, on real pipes
  filter.test.js
  parser.test.js
  resolvers.test.js             ← what Node and TypeScript find, against what xray finds
  scan.test.js                  ← scan, and graph.js and resolveImports.js through it
  scan-typescript.test.js       ← one of several for a part of scan
  testFiles.test.js
  windows.test.js               ← Windows' paths, on any system
  setup.js
  globalSetup.js                ← one temporary folder for a whole run
  helpers/
    fixtures.js                 ← setupFixture
    scanning.js                 ← scanProject: a fixture, its index and its warnings
```

Not every source file needs a test file — see "Implicit Coverage Is Real Coverage" in `/docs/testing-standards.md`.

If a test file grows too large, split it by concern and name each part for it, as
`cli-core-sort.test.js` and `scan-typescript.test.js` are.

## Test Naming

```javascript
describe("scan", () => {
  it("returns empty object for directory with no JS files", () => {
    // Arrange
    // Act
    // Assert
  })
})
```

Use `describe` for the unit under test and `it` with a plain string describing the behavior.

## Fixtures

`setupFixture` writes a project to a new temp directory and returns its path. The test
removes it, and `tests/globalSetup.js` removes what a hung or stopped run leaves:

```javascript
import { rmSync } from "node:fs"

import { afterEach, describe, expect, it } from "vitest"

import { DEFAULTS } from "../src/config.js"
import { scan } from "../src/scan.js"
import { setupFixture } from "./helpers/fixtures.js"

describe("scan", () => {
  let root

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it("lists the files that import a file", () => {
    root = setupFixture({
      "src/math.js": "export const add = (a, b) => a + b",
      "src/calc.js": "import { add } from './math.js'"
    })

    const index = scan(root, {}, DEFAULTS)

    expect(index["src/math.js"].dependents).toEqual(["src/calc.js"])
  })
})
```

## Assertions

- Prefer truthiness checks when all you care about is truthy/falsy
- Use `toEqual` for lists of paths and exports: which ones, and in what order, is the behavior
- Paths in the index are relative to the scanned directory and use `/`

## Mocking

- Mock at the boundary: stdout, stderr and the process. `cli-core.test.js` has a
  `fakeProcess` for `run`.
- Don't mock the file system. Build a fixture, unless none can produce the case on every
  system, such as Windows' paths or a folder that can't be read.
- Don't mock the parsers. Give them real source, unless no real source can produce the case.
- Never mock the module under test.

## Tests That Start a Process

`cli-pipe.test.js` runs the real command, because only a real pipe shows whether the output
arrives whole and what the exit code is. A new test belongs there only if it needs a real
process. `resolvers.test.js` starts Node too, to ask what it finds for an import. Give
each one a limit, as `HANG_LIMIT_MS` does, so that a hang fails the test and leaves
nothing running.

## Running Tests

```bash
npm ci                          # Install the packages, once per checkout
npm test                        # Run every test once
npm test -- tests/scan.test.js  # Run a single file
npm test -- --changed           # Only tests affected by uncommitted changes
npm run test:watch              # Watch mode
npm run test:coverage           # Coverage
npm run mutate                  # Mutation tests, with mutagen
npm run check                   # Lint and layout, with Bun 1.5
```
